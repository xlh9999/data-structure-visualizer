/**
 * 递归可视化用到的值、表达式与语句。
 *
 * 这是刻意做小的一个子集：只覆盖演示递归时真正会写的语句
 * （赋值、自增、列表 add/remove/set/clear、swap），不追求通用。
 * 所有错误都返回中文，方便直接显示在界面上。
 */

export type Primitive = number | string | boolean;
export type Value = Primitive | Primitive[];

export type VarKind = 'number' | 'string' | 'boolean' | 'numbers' | 'strings';

export const VAR_KIND_LABELS: Record<VarKind, string> = {
  number: '整数',
  string: '字符串',
  boolean: '布尔',
  numbers: '数字列表',
  strings: '字符串列表',
};

/** 变量名 / 函数名：字母或下划线开头，只含字母数字下划线。 */
export function isIdentifier(text: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/u.test(text);
}

export function isListKind(kind: VarKind): boolean {
  return kind === 'numbers' || kind === 'strings';
}

export function kindOfValue(value: Value): VarKind {
  if (Array.isArray(value)) {
    return value.every((item) => typeof item === 'number') ? 'numbers' : 'strings';
  }
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'string';
}

export function formatValue(value: Value): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatValue(item)).join(', ')}]`;
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
  }
  return String(value);
}

/** 把用户填的初始值文本解析成对应类型的值。 */
export function parseInitial(kind: VarKind, text: string): Value {
  const raw = text.trim();
  switch (kind) {
    case 'number': {
      const value = Number(raw);
      if (raw.length === 0 || !Number.isFinite(value)) {
        throw new Error(`「${text}」不是有效的数字`);
      }
      return value;
    }
    case 'boolean': {
      if (raw === 'true' || raw === '1') return true;
      if (raw === 'false' || raw === '0') return false;
      throw new Error(`布尔值只能填 true 或 false`);
    }
    case 'string':
      return raw;
    case 'numbers': {
      const parts = splitList(raw);
      return parts.map((part) => {
        const value = Number(part);
        if (!Number.isFinite(value)) throw new Error(`「${part}」不是有效的数字`);
        return value;
      });
    }
    case 'strings':
      return splitList(raw);
  }
}

function splitList(raw: string): string[] {
  const body = raw.replace(/^\[/u, '').replace(/\]$/u, '');
  return body
    .split(/[\s,，、]+/u)
    .map((part) => part.trim().replace(/^["']|["']$/gu, ''))
    .filter((part) => part.length > 0);
}

/* ------------------------------------------------------------------ */
/* 表达式                                                              */
/* ------------------------------------------------------------------ */

interface Token {
  readonly type: 'num' | 'str' | 'ident' | 'op' | 'end';
  readonly text: string;
  readonly pos: number;
}

const TWO_CHAR_OPS = ['==', '!=', '<=', '>=', '&&', '||'];
const ONE_CHAR_OPS = '+-*/%<>!()[],.';

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === ' ' || ch === '\t') {
      i += 1;
      continue;
    }
    if (/[0-9]/u.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/u.test(src[j]!)) j += 1;
      tokens.push({ type: 'num', text: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      let text = '';
      while (j < src.length && src[j] !== ch) {
        if (src[j] === '\\' && j + 1 < src.length) {
          text += src[j + 1];
          j += 2;
          continue;
        }
        text += src[j];
        j += 1;
      }
      if (j >= src.length) throw new Error('字符串少了结尾的引号');
      tokens.push({ type: 'str', text, pos: i });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/u.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/u.test(src[j]!)) j += 1;
      tokens.push({ type: 'ident', text: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) {
      tokens.push({ type: 'op', text: two, pos: i });
      i += 2;
      continue;
    }
    if (ONE_CHAR_OPS.includes(ch)) {
      tokens.push({ type: 'op', text: ch, pos: i });
      i += 1;
      continue;
    }
    throw new Error(`看不懂的字符「${ch}」（第 ${i + 1} 个字符）`);
  }
  tokens.push({ type: 'end', text: '', pos: src.length });
  return tokens;
}

export type Lookup = (name: string) => Value | undefined;

class Parser {
  private index = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  private peek(): Token {
    return this.tokens[this.index]!;
  }

  private eat(op: string): boolean {
    const token = this.peek();
    if (token.type === 'op' && token.text === op) {
      this.index += 1;
      return true;
    }
    return false;
  }

  parse(): Value {
    const value = this.or();
    if (this.peek().type !== 'end') {
      throw new Error(`表达式在「${this.peek().text}」处多了东西`);
    }
    return value;
  }

  private or(): Value {
    let left = this.and();
    while (this.eat('||')) {
      const right = this.and();
      left = asBool(left, '||') || asBool(right, '||');
    }
    return left;
  }

  private and(): Value {
    let left = this.eq();
    while (this.eat('&&')) {
      const right = this.eq();
      left = asBool(left, '&&') && asBool(right, '&&');
    }
    return left;
  }

  private eq(): Value {
    let left = this.rel();
    for (;;) {
      if (this.eat('==')) left = compare(left, this.rel(), '==');
      else if (this.eat('!=')) left = compare(left, this.rel(), '!=');
      else return left;
    }
  }

  private rel(): Value {
    let left = this.add();
    for (;;) {
      if (this.eat('<')) left = order(left, this.add(), '<');
      else if (this.eat('<=')) left = order(left, this.add(), '<=');
      else if (this.eat('>')) left = order(left, this.add(), '>');
      else if (this.eat('>=')) left = order(left, this.add(), '>=');
      else return left;
    }
  }

  private add(): Value {
    let left = this.mul();
    for (;;) {
      if (this.eat('+')) left = plus(left, this.mul());
      else if (this.eat('-')) left = minus(left, this.mul());
      else return left;
    }
  }

  private mul(): Value {
    let left = this.unary();
    for (;;) {
      if (this.eat('*')) left = arithmetic(left, this.unary(), '*');
      else if (this.eat('/')) left = arithmetic(left, this.unary(), '/');
      else if (this.eat('%')) left = arithmetic(left, this.unary(), '%');
      else return left;
    }
  }

  private unary(): Value {
    if (this.eat('-')) {
      const value = this.unary();
      if (typeof value !== 'number') throw new Error('负号只能用在数字上');
      return -value;
    }
    if (this.eat('!')) {
      return !asBool(this.unary(), '!');
    }
    return this.postfix();
  }

  private postfix(): Value {
    let value = this.primary();
    while (this.eat('[')) {
      const index = this.or();
      if (!this.eat(']')) throw new Error('下标少了 ]');
      if (!Array.isArray(value)) throw new Error('只有列表才能用 a[i] 取元素');
      if (typeof index !== 'number' || !Number.isInteger(index)) {
        throw new Error('下标必须是整数');
      }
      if (index < 0 || index >= value.length) {
        throw new Error(`下标 ${index} 越界（列表长度 ${value.length}）`);
      }
      value = value[index]!;
    }
    return value;
  }

  private primary(): Value {
    const token = this.peek();
    if (token.type === 'num') {
      this.index += 1;
      return Number(token.text);
    }
    if (token.type === 'str') {
      this.index += 1;
      return token.text;
    }
    if (token.type === 'ident') {
      this.index += 1;
      if (this.eat('(')) {
        const args: Value[] = [];
        if (!this.eat(')')) {
          for (;;) {
            args.push(this.or());
            if (this.eat(')')) break;
            if (!this.eat(',')) throw new Error('函数参数之间要用逗号分隔');
          }
        }
        return callBuiltin(token.text, args);
      }
      if (token.text === 'true') return true;
      if (token.text === 'false') return false;
      const value = this.lookup(token.text);
      if (value === undefined) throw new Error(`没有叫「${token.text}」的变量`);
      return value;
    }
    if (token.type === 'op' && token.text === '(') {
      this.index += 1;
      const value = this.or();
      if (!this.eat(')')) throw new Error('括号没闭合');
      return value;
    }
    throw new Error(`表达式在这里缺了东西（在「${token.text || '结尾'}」附近）`);
  }

  lookup: Lookup = () => undefined;
}

function asBool(value: Value, op: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${op} 只能用于布尔值`);
  return value;
}

function compare(left: Value, right: Value, op: '==' | '!='): boolean {
  const same =
    (typeof left === 'number' && typeof right === 'number') ||
    (typeof left === 'string' && typeof right === 'string') ||
    (typeof left === 'boolean' && typeof right === 'boolean');
  if (!same) throw new Error(`${op} 两边的类型不一样`);
  const equal = left === right;
  return op === '==' ? equal : !equal;
}

function order(left: Value, right: Value, op: string): boolean {
  if (typeof left !== typeof right) throw new Error(`${op} 两边的类型不一样`);
  if (typeof left === 'number' && typeof right === 'number') {
    if (op === '<') return left < right;
    if (op === '<=') return left <= right;
    if (op === '>') return left > right;
    return left >= right;
  }
  if (typeof left === 'string' && typeof right === 'string') {
    if (op === '<') return left < right;
    if (op === '<=') return left <= right;
    if (op === '>') return left > right;
    return left >= right;
  }
  throw new Error(`${op} 只能比较数字或字符串`);
}

function plus(left: Value, right: Value): Value {
  if (typeof left === 'number' && typeof right === 'number') return left + right;
  if (typeof left === 'string' || typeof right === 'string') {
    if (Array.isArray(left) || Array.isArray(right)) throw new Error('列表不能直接相加');
    return `${left}${right}`;
  }
  throw new Error('+ 只能用于数字相加或字符串拼接');
}

function minus(left: Value, right: Value): Value {
  if (typeof left !== 'number' || typeof right !== 'number') throw new Error('- 只能用于数字');
  return left - right;
}

function arithmetic(left: Value, right: Value, op: string): number {
  if (typeof left !== 'number' || typeof right !== 'number') {
    throw new Error(`${op} 只能用于数字`);
  }
  if (op === '*') return left * right;
  if (right === 0) throw new Error('不能除以 0');
  if (op === '/') return left / right;
  return left % right;
}

function callBuiltin(name: string, args: Value[]): Value {
  switch (name) {
    case 'len': {
      const target = args[0];
      if (args.length !== 1) throw new Error('len() 只接受一个参数');
      if (typeof target === 'string') return target.length;
      if (Array.isArray(target)) return target.length;
      throw new Error('len() 只接受列表或字符串');
    }
    case 'abs': {
      if (args.length !== 1 || typeof args[0] !== 'number') throw new Error('abs() 需要一个数字');
      return Math.abs(args[0]);
    }
    case 'min':
    case 'max': {
      const nums = args.map((arg) => {
        if (typeof arg !== 'number') throw new Error(`${name}() 只接受数字`);
        return arg;
      });
      if (nums.length === 0) throw new Error(`${name}() 至少要一个参数`);
      return name === 'min' ? Math.min(...nums) : Math.max(...nums);
    }
    default:
      throw new Error(`没有叫「${name}()」的函数（可用 len / abs / min / max）`);
  }
}

/** 在给定环境下计算表达式；失败时抛出带中文说明的错误。 */
export function evalExpression(src: string, lookup: Lookup): Value {
  const text = src.trim();
  if (text.length === 0) throw new Error('表达式是空的');
  const parser = new Parser(tokenize(text));
  parser.lookup = lookup;
  return parser.parse();
}

/* ------------------------------------------------------------------ */
/* 语句                                                                */
/* ------------------------------------------------------------------ */

export type Statement =
  | { readonly kind: 'assign'; readonly name: string; readonly op: '=' | '+=' | '-='; readonly expr: string }
  | { readonly kind: 'inc'; readonly name: string; readonly delta: 1 | -1 }
  | { readonly kind: 'method'; readonly name: string; readonly method: string; readonly args: readonly string[] }
  | { readonly kind: 'swap'; readonly name: string; readonly i: string; readonly j: string };

const INC = /^([A-Za-z_][A-Za-z0-9_]*)\s*(\+\+|--)$/u;
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=|=)\s*(.+)$/u;
const SWAP = /^swap\s*\(\s*([^,]+?)\s*,\s*(.+?)\s*,\s*(.+?)\s*\)$/u;
const METHOD = /^([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)$/u;

function splitArgs(src: string): string[] {
  const text = src.trim();
  if (text.length === 0) return [];
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  return parts;
}

export function parseStatement(src: string): Statement {
  const text = src.trim();
  if (!text) throw new Error('这一行是空的');
  let match = INC.exec(text);
  if (match) return { kind: 'inc', name: match[1]!, delta: match[2] === '++' ? 1 : -1 };
  match = SWAP.exec(text);
  if (match) return { kind: 'swap', name: match[1]!, i: match[2]!, j: match[3]! };
  match = METHOD.exec(text);
  if (match) {
    return { kind: 'method', name: match[1]!, method: match[2]!, args: splitArgs(match[3]!) };
  }
  match = ASSIGN.exec(text);
  if (match) {
    return {
      kind: 'assign',
      name: match[1]!,
      op: match[2] as '=' | '+=' | '-=',
      expr: match[3]!,
    };
  }
  throw new Error(`看不懂这行代码「${text}」`);
}

export interface MutCtx {
  get(name: string): Value | undefined;
  /** 只能写基本类型；列表请用 a.set / a.add 修改内容。 */
  set(name: string, value: Value): void;
}

function requireList(value: Value | undefined, name: string): Primitive[] {
  if (value === undefined) throw new Error(`没有叫「${name}」的变量`);
  if (!Array.isArray(value)) throw new Error(`「${name}」不是列表，不能用这个方法`);
  return value;
}

/** 列表元素只能是基本类型：不允许把整个列表塞进去。 */
function asElement(value: Value): Primitive {
  if (Array.isArray(value)) throw new Error('不能把整个列表放进列表里');
  return value;
}

function requireIndex(value: Value, list: readonly Primitive[]): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error('下标必须是整数');
  if (value < 0 || value >= list.length) {
    throw new Error(`下标 ${value} 越界（列表长度 ${list.length}）`);
  }
  return value;
}

/** 执行一条语句；返回一句话描述发生了什么。 */
export function applyStatement(statement: Statement, ctx: MutCtx): string {
  switch (statement.kind) {
    case 'inc': {
      const current = ctx.get(statement.name);
      if (current === undefined) throw new Error(`没有叫「${statement.name}」的变量`);
      if (typeof current !== 'number') throw new Error(`「${statement.name}」不是数字，不能自增`);
      const next = current + statement.delta;
      ctx.set(statement.name, next);
      return `${statement.name} 从 ${formatValue(current)} 变成 ${formatValue(next)}`;
    }
    case 'assign': {
      const right = evalExpression(statement.expr, ctx.get);
      if (statement.op === '=') {
        if (Array.isArray(right)) {
          throw new Error('不能把整个列表赋给变量，请用 a.set(i, v) / a.add(v) 修改列表');
        }
        const previous = ctx.get(statement.name);
        ctx.set(statement.name, right);
        return previous === undefined
          ? `${statement.name} 变成 ${formatValue(right)}`
          : `${statement.name} 从 ${formatValue(previous)} 变成 ${formatValue(right)}`;
      }
      const current = ctx.get(statement.name);
      if (typeof current !== 'number' || typeof right !== 'number') {
        throw new Error(`${statement.op} 只能用于数字`);
      }
      const next = statement.op === '+=' ? current + right : current - right;
      ctx.set(statement.name, next);
      return `${statement.name} 从 ${formatValue(current)} 变成 ${formatValue(next)}`;
    }
    case 'swap': {
      const list = requireList(ctx.get(statement.name), statement.name);
      const i = requireIndex(evalExpression(statement.i, ctx.get), list);
      const j = requireIndex(evalExpression(statement.j, ctx.get), list);
      const left = list[i]!;
      const right = list[j]!;
      list[i] = right;
      list[j] = left;
      return `交换 ${statement.name}[${i}] 与 ${statement.name}[${j}]：${formatValue(left)} ↔ ${formatValue(right)}`;
    }
    case 'method': {
      const list = requireList(ctx.get(statement.name), statement.name);
      const args = statement.args.map((arg) => evalExpression(arg, ctx.get));
      switch (statement.method) {
        case 'add': {
          if (args.length !== 1) throw new Error('add() 需要一个参数');
          list.push(asElement(args[0]!));
          return `${statement.name}.add(${formatValue(args[0]!)})，现在 ${formatValue(list)}`;
        }
        case 'removeAt': {
          if (args.length !== 1) throw new Error('removeAt() 需要一个下标');
          const index = requireIndex(args[0]!, list);
          const [removed] = list.splice(index, 1);
          return `${statement.name}.removeAt(${index}) 取出 ${formatValue(removed ?? '')}`;
        }
        case 'remove': {
          if (args.length !== 1) throw new Error('remove() 需要一个值');
          const index = list.indexOf(asElement(args[0]!));
          if (index < 0) throw new Error(`列表里没有 ${formatValue(args[0]!)}`);
          list.splice(index, 1);
          return `${statement.name}.remove(${formatValue(args[0]!)})，现在 ${formatValue(list)}`;
        }
        case 'set': {
          if (args.length !== 2) throw new Error('set() 需要下标和值');
          const index = requireIndex(args[0]!, list);
          const old = list[index]!;
          list[index] = asElement(args[1]!);
          return `${statement.name}[${index}] 从 ${formatValue(old)} 变成 ${formatValue(args[1]!)}`;
        }
        case 'clear': {
          list.splice(0, list.length);
          return `${statement.name}.clear() 清空列表`;
        }
        default:
          throw new Error(`列表不支持 .${statement.method}()（可用 add / removeAt / remove / set / clear）`);
      }
    }
    default: {
      const never: never = statement;
      throw new Error(`未知语句：${JSON.stringify(never)}`);
    }
  }
}
