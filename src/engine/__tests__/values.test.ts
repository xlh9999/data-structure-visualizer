import { describe, expect, it } from 'vitest';
import {
  applyStatement,
  evalExpression,
  formatValue,
  parseInitial,
  parseStatement,
} from '../values';

function env(values: Record<string, number | string | boolean | number[]> = {}) {
  return (name: string) => values[name];
}

describe('值解析', () => {
  it('数字、布尔、字符串', () => {
    expect(parseInitial('number', ' 42 ')).toBe(42);
    expect(parseInitial('boolean', 'true')).toBe(true);
    expect(parseInitial('string', ' abc ')).toBe('abc');
  });

  it('数字列表支持空格、逗号和方括号', () => {
    expect(parseInitial('numbers', '[1, 2, 3]')).toEqual([1, 2, 3]);
    expect(parseInitial('numbers', '1 2 3')).toEqual([1, 2, 3]);
    expect(parseInitial('strings', 'a, b')).toEqual(['a', 'b']);
  });

  it('非法输入给出中文提示', () => {
    expect(() => parseInitial('number', 'abc')).toThrow('不是有效的数字');
    expect(() => parseInitial('boolean', 'yes')).toThrow('true 或 false');
    expect(() => parseInitial('numbers', '1, x')).toThrow('不是有效的数字');
  });

  it('显示列表', () => {
    expect(formatValue([1, 2, 3])).toBe('[1, 2, 3]');
    expect(formatValue(2.5)).toBe('2.5');
    expect(formatValue(true)).toBe('true');
  });
});

describe('表达式', () => {
  it('四则运算与优先级', () => {
    expect(evalExpression('1 + 2 * 3', env())).toBe(7);
    expect(evalExpression('(1 + 2) * 3', env())).toBe(9);
    expect(evalExpression('10 % 4', env())).toBe(2);
    expect(evalExpression('-3 + 1', env())).toBe(-2);
  });

  it('读取变量和下标', () => {
    expect(evalExpression('n - 1', env({ n: 4 }))).toBe(3);
    expect(evalExpression('a[1]', env({ a: [5, 6, 7] }))).toBe(6);
    expect(evalExpression('a[i] + 1', env({ a: [5, 6, 7], i: 2 }))).toBe(8);
  });

  it('比较与逻辑', () => {
    expect(evalExpression('first < n', env({ first: 0, n: 4 }))).toBe(true);
    expect(evalExpression('n == 4', env({ n: 4 }))).toBe(true);
    expect(evalExpression('n != 4', env({ n: 4 }))).toBe(false);
    expect(evalExpression('a && !b', env({ a: true, b: false }))).toBe(true);
  });

  it('字符串拼接与 len', () => {
    expect(evalExpression("'a' + 'b'", env())).toBe('ab');
    expect(evalExpression('len(a)', env({ a: [1, 2, 3] }))).toBe(3);
    expect(evalExpression('len(s)', env({ s: 'abcd' }))).toBe(4);
    expect(evalExpression('max(1, 3, 2)', env())).toBe(3);
  });

  it('错误信息说人话', () => {
    expect(() => evalExpression('x + 1', env())).toThrow('没有叫「x」的变量');
    expect(() => evalExpression('1 +', env())).toThrow('缺了东西');
    expect(() => evalExpression('a[9]', env({ a: [1] }))).toThrow('越界');
    expect(() => evalExpression("true + 1", env())).toThrow('+ 只能用于');
    expect(() => evalExpression('1 / 0', env())).toThrow('不能除以 0');
    expect(() => evalExpression('len(1)', env())).toThrow('len() 只接受');
  });
});

describe('语句', () => {
  const run = (line: string, initial: Record<string, number | string | boolean | number[]> = {}) => {
    const vars: Record<string, number | string | boolean | number[]> = { ...initial };
    const ctx = {
      get: (name: string) => vars[name],
      set: (name: string, value: number | string | boolean | number[]) => {
        vars[name] = value;
      },
    };
    const detail = applyStatement(parseStatement(line), ctx);
    return { vars, detail };
  };

  it('赋值、自增与复合赋值', () => {
    expect(run('x = 2 * 3', { x: 0 }).vars.x).toBe(6);
    expect(run('x++', { x: 1 }).vars.x).toBe(2);
    expect(run('x--', { x: 1 }).vars.x).toBe(0);
    expect(run('x += 4', { x: 1 }).vars.x).toBe(5);
    expect(run('x -= 4', { x: 5 }).vars.x).toBe(1);
  });

  it('列表方法 add / removeAt / set / remove / clear', () => {
    expect(run('a.add(4)', { a: [1, 2, 3] }).vars.a).toEqual([1, 2, 3, 4]);
    expect(run('a.removeAt(1)', { a: [1, 2, 3] }).vars.a).toEqual([1, 3]);
    expect(run('a.set(0, 9)', { a: [1, 2] }).vars.a).toEqual([9, 2]);
    expect(run('a.remove(2)', { a: [1, 2, 3] }).vars.a).toEqual([1, 3]);
    expect(run('a.clear()', { a: [1, 2] }).vars.a).toEqual([]);
  });

  it('swap 交换两个元素', () => {
    const result = run('swap(a, 0, 2)', { a: [1, 2, 3] });
    expect(result.vars.a).toEqual([3, 2, 1]);
    expect(result.detail).toContain('交换');
  });

  it('方法带表达式参数', () => {
    const result = run('a.add(n + 1)', { a: [], n: 3 });
    expect(result.vars.a).toEqual([4]);
  });

  it('错误信息说人话', () => {
    expect(() => parseStatement('x = ')).toThrow();
    expect(() => run('x++', {})).toThrow('没有叫「x」');
    expect(() => run('a.add(1)', { a: 3 })).toThrow('不是列表');
    expect(() => run('a.removeAt(5)', { a: [1] })).toThrow('越界');
    expect(() => run('a.foo(1)', { a: [1] })).toThrow('不支持');
  });
});
