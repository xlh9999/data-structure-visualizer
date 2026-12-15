import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { formatCall, QUEUE_KIND_LABELS, STRUCTURE_LABELS } from '../engine/format';
import type { StructureId } from '../engine/format';
import { describeGraphEdge, graphNodeOptions, MAX_GRAPH_NODES } from '../engine/graph';
import { isRecursionActive } from '../engine/recursion';
import {
  DEFAULT_INSTANCE_IDS,
  INSTANCE_KIND_LABELS,
  INSTANCE_KINDS,
  instancesOf,
  MAX_INSTANCE_NAME_LENGTH,
  MAX_INSTANCES_PER_KIND,
} from '../engine/scene';
import { defaultNodeName, depthOf, findFirstEmptySlot, treeMap, treeOptions } from '../engine/tree';
import type {
  ArrayInstance,
  GraphInstance,
  InstanceKind,
  MatrixInstance,
  Operation,
  QueueInstance,
  QueueKind,
  Scene,
  StackInstance,
  TreeInstance,
} from '../engine/types';
import { useAppStore, useCurrentScene } from '../store/useAppStore';
import { RecursionForm } from './RecursionForm';

interface Option {
  readonly id: string;
  readonly label: string;
}

interface NamedInstance {
  readonly id: string;
  readonly name: string;
}

const QUEUE_KINDS: readonly QueueKind[] = ['simple', 'deque', 'circular'];

type Selection = Record<InstanceKind, string>;

function readNumber(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return Number.NaN;
  return Number(trimmed);
}

function readInt(raw: string): number {
  return Number(raw.trim());
}

function parseArgs(raw: string): string[] {
  return raw
    .split(/[,，、\s]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** 下拉框当前值可能因为撤销而失效，这时回退到第一个可选项。 */
function pickId(options: readonly Option[], current: string): string {
  if (options.some((option) => option.id === current)) return current;
  return options[0]?.id ?? '';
}

/** 选中的实例可能已经被删除，这时回退到第一个实例。 */
function pickInstance(list: readonly NamedInstance[], current: string): string {
  if (list.some((item) => item.id === current)) return current;
  return list[0]?.id ?? '';
}

/** 实例 id 全局唯一，可以反查它属于哪种结构。 */
function kindOfInstance(scene: Scene, id: string): InstanceKind | null {
  for (const kind of INSTANCE_KINDS) {
    if (instancesOf(scene, kind).some((item) => item.id === id)) return kind;
  }
  return null;
}

function useExecute(): (op: Operation) => boolean {
  return useAppStore((state) => state.execute);
}

/* ------------------------------ 实例管理 ------------------------------ */

function InstanceBar({
  kind,
  list,
  selectedId,
  onSelect,
}: {
  readonly kind: InstanceKind;
  readonly list: readonly NamedInstance[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
}) {
  const execute = useExecute();
  const [nameDraft, setNameDraft] = useState('');
  const current = list.find((item) => item.id === selectedId);
  const full = list.length >= MAX_INSTANCES_PER_KIND;

  const handleAdd = () => {
    execute({ type: 'instance:add', kind });
  };

  const handleRename = (event: FormEvent) => {
    event.preventDefault();
    if (!current) return;
    if (execute({ type: 'instance:rename', kind, id: current.id, name: nameDraft })) {
      setNameDraft('');
    }
  };

  const handleRemove = () => {
    if (!current) return;
    execute({ type: 'instance:remove', kind, id: current.id });
  };

  return (
    <div className="instance-bar">
      <div className="section-head">
        <span className="section-label">{INSTANCE_KIND_LABELS[kind]}实例</span>
        <span className="section-hint">
          共 {list.length} 个 · 最多 {MAX_INSTANCES_PER_KIND} 个
        </span>
      </div>
      <div className="instance-chips" role="tablist" aria-label="选择要操作的实例">
        {list.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === selectedId}
            className={`instance-chip${item.id === selectedId ? ' is-active' : ''}`}
            onClick={() => onSelect(item.id)}
            title={`对「${item.name}」执行下面的操作`}
          >
            {item.name}
          </button>
        ))}
        <button
          type="button"
          className="instance-chip is-add"
          onClick={handleAdd}
          disabled={full}
          title={full ? `每种结构最多 ${MAX_INSTANCES_PER_KIND} 个实例` : '新建一个空实例'}
        >
          ＋ 新建
        </button>
      </div>
      {current ? (
        <form className="instance-rename" onSubmit={handleRename}>
          <input
            className="input"
            value={nameDraft}
            onChange={(event) => setNameDraft(event.target.value)}
            placeholder={`重命名「${current.name}」`}
            maxLength={MAX_INSTANCE_NAME_LENGTH}
            aria-label="新的实例名"
          />
          <button type="submit" className="btn btn-secondary btn-small" disabled={!nameDraft.trim()}>
            重命名
          </button>
          <button
            type="button"
            className="btn btn-danger-soft btn-small"
            onClick={handleRemove}
            disabled={list.length <= 1}
            title={list.length <= 1 ? '至少保留一个实例' : `删除「${current.name}」`}
          >
            删除
          </button>
        </form>
      ) : null}
      <p className="hint">
        下面的操作都作用在选中的「{current?.name ?? '—'}」上；新建的实例是空的，可以分别往里放数据。
      </p>
    </div>
  );
}

/* ------------------------------ 数组 ------------------------------ */

function ArrayForm({ instance }: { readonly instance: ArrayInstance }) {
  const execute = useExecute();
  const [list, setList] = useState('3, 1, 4, 1, 5');
  const [capacity, setCapacity] = useState(String(instance.capacity));
  const [appendValue, setAppendValue] = useState('7');
  const [index, setIndex] = useState('0');
  const [value, setValue] = useState('9');
  const [swapA, setSwapA] = useState('0');
  const [swapB, setSwapB] = useState('1');
  const [newCapacity, setNewCapacity] = useState(String(instance.capacity + 2));
  const target = instance.id;

  useEffect(() => {
    setCapacity(String(instance.capacity));
    setNewCapacity(String(instance.capacity + 2));
  }, [instance.capacity, instance.id]);

  const handleSet = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'array:set', target, values: list, capacity: readNumber(capacity) });
  };

  const handleAppend = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'array:append', target, value: appendValue });
  };

  const handleCapacity = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'array:capacity', target, capacity: readNumber(newCapacity) });
  };

  const full = instance.items.length >= instance.capacity;

  return (
    <div className="form-stack">
      <form className="op-section" onSubmit={handleSet}>
        <div className="section-head">
          <span className="section-label">整个数组</span>
          <span className="section-hint">替换全部元素</span>
        </div>
        <label className="field">
          <span className="field-label">元素（逗号 / 空格分隔）</span>
          <input
            className="input"
            value={list}
            onChange={(event) => setList(event.target.value)}
            placeholder="例如：3, 1, 4, 1, 5"
            aria-label="数组元素列表"
            maxLength={400}
          />
        </label>
        <div className="inline-row">
          <label className="field">
            <span className="field-label">容量</span>
            <input
              className="input"
              type="number"
              min={1}
              max={40}
              step={1}
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
              aria-label="数组容量"
            />
          </label>
          <button type="submit" className="btn btn-primary">
            设置数组
          </button>
        </div>
      </form>

      <form className="op-section" onSubmit={handleAppend}>
        <div className="section-head">
          <span className="section-label">末尾追加</span>
          <span className="section-hint">默认的插入方式</span>
        </div>
        <div className="inline-row">
          <input
            className="input"
            value={appendValue}
            onChange={(event) => setAppendValue(event.target.value)}
            placeholder="要追加的元素"
            maxLength={24}
            aria-label="要追加的元素"
          />
          <button type="submit" className="btn btn-primary">
            追加
          </button>
        </div>
        <p className="hint">
          不需要索引：只要数组还没装满（当前 {instance.items.length} / {instance.capacity}
          ），新元素就接在末尾；装满后需要先删除元素或扩大容量。
        </p>
      </form>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">指定位置</span>
          <span className="section-hint">索引从 0 开始</span>
        </div>
        <div className="field-grid two">
          <label className="field">
            <span className="field-label">索引</span>
            <input
              className="input"
              type="number"
              min={0}
              step={1}
              value={index}
              onChange={(event) => setIndex(event.target.value)}
              aria-label="数组索引"
            />
          </label>
          <label className="field">
            <span className="field-label">值</span>
            <input
              className="input"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              maxLength={24}
              aria-label="元素值"
            />
          </label>
        </div>
        <div className="btn-grid three">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              execute({ type: 'array:insert', target, index: readNumber(index), value })
            }
          >
            插入
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              execute({ type: 'array:update', target, index: readNumber(index), value })
            }
          >
            修改
          </button>
          <button
            type="button"
            className="btn btn-danger-soft"
            onClick={() => execute({ type: 'array:delete', target, index: readNumber(index) })}
          >
            删除
          </button>
        </div>
        <p className="hint">
          插入会先检查容量{full ? '（数组已满，会被拒绝）' : ''}，再把该位置之后的元素整体右移一格，最后放入新元素；修改 / 删除必须指向已有索引。
        </p>
      </div>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">交换两个位置</span>
          <span className="section-hint">先抬出数组再互换</span>
        </div>
        <div className="field-grid two">
          <label className="field">
            <span className="field-label">索引 A</span>
            <input
              className="input"
              type="number"
              min={0}
              step={1}
              value={swapA}
              onChange={(event) => setSwapA(event.target.value)}
              aria-label="交换索引 A"
            />
          </label>
          <label className="field">
            <span className="field-label">索引 B</span>
            <input
              className="input"
              type="number"
              min={0}
              step={1}
              value={swapB}
              onChange={(event) => setSwapB(event.target.value)}
              aria-label="交换索引 B"
            />
          </label>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() =>
            execute({ type: 'array:swap', target, i: readNumber(swapA), j: readNumber(swapB) })
          }
        >
          交换元素
        </button>
      </div>

      <form className="op-section" onSubmit={handleCapacity}>
        <div className="section-head">
          <span className="section-label">调整容量</span>
          <span className="section-hint">不移动元素</span>
        </div>
        <div className="inline-row">
          <input
            className="input"
            type="number"
            min={1}
            max={40}
            step={1}
            value={newCapacity}
            onChange={(event) => setNewCapacity(event.target.value)}
            aria-label="新的数组容量"
          />
          <button type="submit" className="btn btn-secondary">
            调整
          </button>
        </div>
        <p className="hint">容量不能小于当前元素个数；扩大后可以继续在末尾追加。</p>
      </form>
    </div>
  );
}

/* ------------------------------ 二维数组 ------------------------------ */

function MatrixForm({ instance }: { readonly instance: MatrixInstance }) {
  const execute = useExecute();
  const [rows, setRows] = useState(String(instance.rows || 3));
  const [cols, setCols] = useState(String(instance.cols || 4));
  const [values, setValues] = useState('1 2 3 4 / 5 6 7 8 / 9 10 11 12');
  const [row, setRow] = useState('0');
  const [col, setCol] = useState('0');
  const [cellValue, setCellValue] = useState('0');
  const [lineIndex, setLineIndex] = useState('0');
  const [columnIndex, setColumnIndex] = useState('0');
  const target = instance.id;

  useEffect(() => {
    if (instance.rows === 0) return;
    setRows(String(instance.rows));
    setCols(String(instance.cols));
  }, [instance.rows, instance.cols, instance.id]);

  const handleSet = (event: FormEvent) => {
    event.preventDefault();
    execute({
      type: 'matrix:set',
      target,
      rows: readInt(rows),
      cols: readInt(cols),
      values,
    });
  };

  const handleUpdate = (event: FormEvent) => {
    event.preventDefault();
    execute({
      type: 'matrix:update',
      target,
      row: readInt(row),
      col: readInt(col),
      value: cellValue,
    });
  };

  const empty = instance.rows === 0;

  return (
    <div className="form-stack">
      <form className="op-section" onSubmit={handleSet}>
        <div className="section-head">
          <span className="section-label">设置二维数组</span>
          <span className="section-hint">按行优先填入</span>
        </div>
        <div className="field-grid two">
          <label className="field">
            <span className="field-label">行数</span>
            <input
              className="input"
              value={rows}
              onChange={(event) => setRows(event.target.value)}
              maxLength={2}
              aria-label="行数"
            />
          </label>
          <label className="field">
            <span className="field-label">列数</span>
            <input
              className="input"
              value={cols}
              onChange={(event) => setCols(event.target.value)}
              maxLength={2}
              aria-label="列数"
            />
          </label>
        </div>
        <label className="field">
          <span className="field-label">初始值（按行优先，多余的忽略）</span>
          <textarea
            className="input textarea"
            value={values}
            onChange={(event) => setValues(event.target.value)}
            rows={3}
            placeholder="1 2 3 4 / 5 6 7 8"
            aria-label="二维数组初始值"
          />
        </label>
        <p className="hint">
          用空格、逗号或换行分隔都行；不够的格子留空，显示为「·」。
        </p>
        <button type="submit" className="btn btn-primary btn-block">
          设置二维数组
        </button>
      </form>

      <form className="op-section" onSubmit={handleUpdate}>
        <div className="section-head">
          <span className="section-label">修改单元格</span>
          <span className="section-hint">{empty ? '先设置行列' : `a[${row || 0}][${col || 0}]`}</span>
        </div>
        <div className="field-grid three">
          <label className="field">
            <span className="field-label">行 i</span>
            <input
              className="input"
              value={row}
              onChange={(event) => setRow(event.target.value)}
              maxLength={2}
              aria-label="单元格行号"
            />
          </label>
          <label className="field">
            <span className="field-label">列 j</span>
            <input
              className="input"
              value={col}
              onChange={(event) => setCol(event.target.value)}
              maxLength={2}
              aria-label="单元格列号"
            />
          </label>
          <label className="field">
            <span className="field-label">新值</span>
            <input
              className="input"
              value={cellValue}
              onChange={(event) => setCellValue(event.target.value)}
              maxLength={24}
              aria-label="单元格新值"
            />
          </label>
        </div>
        <button type="submit" className="btn btn-secondary btn-block" disabled={empty}>
          写入 a[i][j]
        </button>
      </form>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">插入 / 删除行</span>
          <span className="section-hint">后面的行整体挪动</span>
        </div>
        <label className="field">
          <span className="field-label">行号</span>
          <input
            className="input"
            value={lineIndex}
            onChange={(event) => setLineIndex(event.target.value)}
            maxLength={2}
            aria-label="行号"
          />
        </label>
        <div className="btn-grid two">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => execute({ type: 'matrix:insertRow', target, row: readInt(lineIndex) })}
            disabled={empty}
          >
            在它前面插入一行
          </button>
          <button
            type="button"
            className="btn btn-danger-soft"
            onClick={() => execute({ type: 'matrix:deleteRow', target, row: readInt(lineIndex) })}
            disabled={empty}
          >
            删除这一行
          </button>
        </div>
        <p className="hint">插入位置 0 表示插在最前面；删除后下面的行会上移，地址随之变化。</p>
      </div>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">插入 / 删除列</span>
          <span className="section-hint">后面的列整体挪动</span>
        </div>
        <label className="field">
          <span className="field-label">列号</span>
          <input
            className="input"
            value={columnIndex}
            onChange={(event) => setColumnIndex(event.target.value)}
            maxLength={2}
            aria-label="列号"
          />
        </label>
        <div className="btn-grid two">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => execute({ type: 'matrix:insertCol', target, col: readInt(columnIndex) })}
            disabled={empty}
          >
            在它前面插入一列
          </button>
          <button
            type="button"
            className="btn btn-danger-soft"
            onClick={() => execute({ type: 'matrix:deleteCol', target, col: readInt(columnIndex) })}
            disabled={empty}
          >
            删除这一列
          </button>
        </div>
        <p className="hint">按行存储时，插入一列会让每一行都往后挪一格。</p>
      </div>
    </div>
  );
}

/* ------------------------------ 栈 ------------------------------ */

function StackForm({ instance }: { readonly instance: StackInstance }) {
  const execute = useExecute();
  const [value, setValue] = useState('A');
  const target = instance.id;

  const handlePush = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'stack:push', target, value });
  };

  const top = instance.items[instance.items.length - 1];

  return (
    <div className="form-stack">
      <form className="op-section" onSubmit={handlePush}>
        <div className="section-head">
          <span className="section-label">压栈</span>
          <span className="section-hint">LIFO · 后进先出</span>
        </div>
        <div className="inline-row">
          <input
            className="input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="要压入的元素"
            maxLength={24}
            aria-label="要压入栈的元素"
          />
          <button type="submit" className="btn btn-primary">
            push 压栈
          </button>
        </div>
        <p className="hint">
          新元素出现在栈顶{top ? `（当前栈顶「${top.value}」）` : ''}，原来的栈顶被压在下面。
        </p>
      </form>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">出栈 / 查看</span>
        </div>
        <div className="btn-grid two">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => execute({ type: 'stack:pop', target })}
          >
            pop 弹出
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => execute({ type: 'stack:peek', target })}
          >
            peek 栈顶
          </button>
        </div>
        <p className="hint">peek 只查看栈顶，不改变栈内容，但会记录为一步。</p>
      </div>
    </div>
  );
}

/* ------------------------------ 队列 ------------------------------ */

function QueueForm({ instance }: { readonly instance: QueueInstance }) {
  const execute = useExecute();
  const [kind, setKind] = useState<QueueKind>(instance.kind);
  const [capacity, setCapacity] = useState(String(instance.capacity));
  const [value, setValue] = useState('任务一');
  const target = instance.id;

  useEffect(() => {
    setKind(instance.kind);
    setCapacity(String(instance.capacity));
  }, [instance.kind, instance.capacity, instance.id]);

  const handleConfigure = (event: FormEvent) => {
    event.preventDefault();
    const op: Operation =
      kind === 'circular'
        ? { type: 'queue:configure', target, kind, capacity: readNumber(capacity) }
        : { type: 'queue:configure', target, kind };
    execute(op);
  };

  const handleEnqueue = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'queue:enqueue', target, value });
  };

  const deque = instance.kind === 'deque';

  return (
    <div className="form-stack">
      <form className="op-section" onSubmit={handleConfigure}>
        <div className="section-head">
          <span className="section-label">队列类型</span>
          <span className="section-hint">当前：{QUEUE_KIND_LABELS[instance.kind]}</span>
        </div>
        <label className="field">
          <span className="field-label">选择类型</span>
          <select
            className="input select"
            value={kind}
            onChange={(event) => setKind(event.target.value as QueueKind)}
            aria-label="队列类型"
          >
            {QUEUE_KINDS.map((item) => (
              <option key={item} value={item}>
                {QUEUE_KIND_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        {kind === 'circular' ? (
          <label className="field">
            <span className="field-label">循环队列容量（2 ~ 12）</span>
            <input
              className="input"
              type="number"
              min={2}
              max={12}
              step={1}
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
              aria-label="循环队列容量"
            />
          </label>
        ) : null}
        <button type="submit" className="btn btn-secondary btn-block">
          切换队列类型
        </button>
        <p className="hint">
          单向队列只能队尾入队、队首出队；双向队列两端都能操作；循环队列用固定槽位，首尾相接。每个实例可以有自己的类型。
        </p>
      </form>

      <form className="op-section" onSubmit={handleEnqueue}>
        <div className="section-head">
          <span className="section-label">入队</span>
          <span className="section-hint">FIFO · 先进先出</span>
        </div>
        <div className="inline-row">
          <input
            className="input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="要加入队列的元素"
            maxLength={24}
            aria-label="要加入队列的元素"
          />
          <button type="submit" className="btn btn-primary">
            enqueue
          </button>
        </div>
        {deque ? (
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => execute({ type: 'queue:pushFront', target, value })}
          >
            pushFront 队首入队
          </button>
        ) : null}
        <p className="hint">元素默认从队尾加入，排在已有元素之后。</p>
      </form>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">出队</span>
        </div>
        <div className={deque ? 'btn-grid two' : 'btn-grid'}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => execute({ type: 'queue:dequeue', target })}
          >
            dequeue 出队
          </button>
          {deque ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => execute({ type: 'queue:popBack', target })}
            >
              popBack 队尾出队
            </button>
          ) : null}
        </div>
        <p className="hint">出队总是移除队首元素，对应排队时最先到达的任务。</p>
      </div>
    </div>
  );
}

/* ------------------------------ 树 ------------------------------ */

/** 插入节点留空时，引擎会按位置起的名字（用于输入框占位提示）。 */
function previewNodeName(
  nodes: TreeInstance['nodes'],
  parentId: string,
  side: 'left' | 'right',
): string | null {
  if (nodes.length === 0) return null;
  const byId = treeMap(nodes);
  let resolvedParent = parentId;
  let resolvedSide = side;
  if (!resolvedParent) {
    const slot = findFirstEmptySlot(nodes);
    if (!slot) return null;
    resolvedParent = slot.parentId;
    resolvedSide = slot.side;
  }
  const parent = byId.get(resolvedParent);
  if (!parent) return null;
  return defaultNodeName(resolvedSide, depthOf(nodes, parent.id) + 1);
}

function TreeForm({ instance }: { readonly instance: TreeInstance }) {
  const execute = useExecute();
  const [levelOrder, setLevelOrder] = useState('');
  const [insertValue, setInsertValue] = useState('');
  const [parentId, setParentId] = useState('');
  const [side, setSide] = useState<'left' | 'right'>('left');
  const [targetId, setTargetId] = useState('');
  const [updateValue, setUpdateValue] = useState('');
  const target = instance.id;

  const nodes = treeOptions(instance.nodes);
  const selected = pickId(nodes, targetId);
  const autoName = previewNodeName(instance.nodes, parentId, side);

  const handleSet = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'tree:set', target, values: levelOrder });
  };

  const handleInsert = (event: FormEvent) => {
    event.preventDefault();
    if (parentId) execute({ type: 'tree:insert', target, value: insertValue, parentId, side });
    else execute({ type: 'tree:insert', target, value: insertValue });
  };

  return (
    <div className="form-stack">
      <form className="op-section" onSubmit={handleSet}>
        <div className="section-head">
          <span className="section-label">整棵树</span>
          <span className="section-hint">按层序书写</span>
        </div>
        <div className="inline-row">
          <input
            className="input"
            value={levelOrder}
            onChange={(event) => setLevelOrder(event.target.value)}
            placeholder="A, B, C, null, E"
            aria-label="层序节点列表"
            maxLength={400}
          />
          <button type="submit" className="btn btn-primary">
            设置树
          </button>
        </div>
        <p className="hint">用 null（或 空 / _ / -）表示空位，例如「A, B, C, null, E」表示 E 是 B 的右子节点。</p>
      </form>

      <form className="op-section" onSubmit={handleInsert}>
        <div className="section-head">
          <span className="section-label">插入节点</span>
          <span className="section-hint">默认找第一个空位</span>
        </div>
        <label className="field">
          <span className="field-label">节点值（自己填，也可以留空）</span>
          <input
            className="input"
            value={insertValue}
            onChange={(event) => setInsertValue(event.target.value)}
            maxLength={24}
            placeholder={autoName ? `留空则命名为 ${autoName}` : '例如：A'}
            aria-label="要插入的节点值"
          />
        </label>
        <div className="field-grid two">
          <label className="field">
            <span className="field-label">父节点</span>
            <select
              className="input select"
              value={parentId}
              onChange={(event) => setParentId(event.target.value)}
              aria-label="父节点"
            >
              <option value="">自动（第一个空位）</option>
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">左右位置</span>
            <select
              className="input select"
              value={side}
              onChange={(event) => setSide(event.target.value as 'left' | 'right')}
              aria-label="左右位置"
              disabled={!parentId}
            >
              <option value="left">左子</option>
              <option value="right">右子</option>
            </select>
          </label>
        </div>
        <button type="submit" className="btn btn-primary btn-block">
          插入节点
        </button>
        <p className="hint">
          选择父节点后必须同时指定左 / 右；不选父节点时自动放到层序上的第一个空位。留空节点值时按位置命名：根节点的孩子叫 L / R，更深一层依次是 L1 / R1、L2 / R2…
        </p>
      </form>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">修改 / 删除节点</span>
          <span className="section-hint">只能删除叶子</span>
        </div>
        <label className="field">
          <span className="field-label">选择节点</span>
          <select
            className="input select"
            value={selected}
            onChange={(event) => setTargetId(event.target.value)}
            aria-label="要操作的节点"
            disabled={nodes.length === 0}
          >
            {nodes.length === 0 ? <option value="">（树为空）</option> : null}
            {nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.label}
              </option>
            ))}
          </select>
        </label>
        <div className="inline-row">
          <input
            className="input"
            value={updateValue}
            onChange={(event) => setUpdateValue(event.target.value)}
            maxLength={24}
            aria-label="新的节点值"
            placeholder="填入新的值"
          />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              execute({ type: 'tree:update', target, nodeId: selected, value: updateValue })
            }
            disabled={!selected}
          >
            修改
          </button>
        </div>
        <button
          type="button"
          className="btn btn-danger-soft btn-block"
          onClick={() => execute({ type: 'tree:delete', target, nodeId: selected })}
          disabled={!selected}
        >
          删除节点
        </button>
      </div>
    </div>
  );
}

/* ------------------------------ 图 ------------------------------ */

function GraphForm({ instance }: { readonly instance: GraphInstance }) {
  const execute = useExecute();
  const directed = useAppStore((state) => state.directed);
  const setDirected = useAppStore((state) => state.setDirected);
  const [nodeValues, setNodeValues] = useState('A, B, C');
  const [removeId, setRemoveId] = useState('');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [edgeId, setEdgeId] = useState('');
  const target = instance.id;

  const nodes = graphNodeOptions(instance.nodes);
  const edges: Option[] = instance.edges.map((edge, index) => ({
    id: edge.id,
    label: `${index + 1}. ${describeGraphEdge(instance.nodes, edge)}`,
  }));
  const remove = pickId(nodes, removeId);
  const from = pickId(nodes, fromId);
  const to = pickId(nodes, toId);
  const edge = pickId(edges, edgeId);

  const handleAddNodes = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'graph:addNodes', target, values: nodeValues });
  };

  return (
    <div className="form-stack">
      <form className="op-section" onSubmit={handleAddNodes}>
        <div className="section-head">
          <span className="section-label">添加顶点</span>
          <span className="section-hint">可一次加多个</span>
        </div>
        <div className="inline-row">
          <input
            className="input"
            value={nodeValues}
            onChange={(event) => setNodeValues(event.target.value)}
            placeholder="A, B, C"
            maxLength={160}
            aria-label="顶点值"
          />
          <button type="submit" className="btn btn-primary">
            添加顶点
          </button>
        </div>
        <p className="hint">
          用逗号、空格或换行分隔，例如 <code>A, B, C</code>，会一次按顺序加进图里（最多 {MAX_GRAPH_NODES} 个顶点）。
        </p>
      </form>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">添加边</span>
          <span className="section-hint">也可以在画布上点两个顶点</span>
        </div>
        <div className="field-grid two">
          <label className="field">
            <span className="field-label">起点</span>
            <select
              className="input select"
              value={from}
              onChange={(event) => setFromId(event.target.value)}
              aria-label="边的起点"
              disabled={nodes.length === 0}
            >
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">终点</span>
            <select
              className="input select"
              value={to}
              onChange={(event) => setToId(event.target.value)}
              aria-label="边的终点"
              disabled={nodes.length === 0}
            >
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={directed}
            onChange={(event) => setDirected(event.target.checked)}
          />
          <span>有向边（从起点指向终点）</span>
        </label>
        <p className="hint">这里的选择也会同步到画布的连线模式：开启后在图上点两下顶点即可连边。</p>
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => execute({ type: 'graph:addEdge', target, from, to, directed })}
          disabled={!from || !to}
        >
          添加边
        </button>
      </div>

      <div className="op-section">
        <div className="section-head">
          <span className="section-label">删除</span>
          <span className="section-hint">删除顶点会一并移除它的边</span>
        </div>
        <label className="field">
          <span className="field-label">顶点</span>
          <select
            className="input select"
            value={remove}
            onChange={(event) => setRemoveId(event.target.value)}
            aria-label="要删除的顶点"
            disabled={nodes.length === 0}
          >
            {nodes.length === 0 ? <option value="">（图为空）</option> : null}
            {nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-danger-soft btn-block"
          onClick={() => execute({ type: 'graph:removeNode', target, nodeId: remove })}
          disabled={!remove}
        >
          删除顶点
        </button>
        <label className="field">
          <span className="field-label">边</span>
          <select
            className="input select"
            value={edge}
            onChange={(event) => setEdgeId(event.target.value)}
            aria-label="要删除的边"
            disabled={edges.length === 0}
          >
            {edges.length === 0 ? <option value="">（还没有边）</option> : null}
            {edges.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-danger-soft btn-block"
          onClick={() => execute({ type: 'graph:removeEdge', target, edgeId: edge })}
          disabled={!edge}
        >
          删除边
        </button>
      </div>
    </div>
  );
}

/* ------------------------------ 调用栈 / 注释 ------------------------------ */

/** 手动压栈 / 弹栈：不写递归函数，也能单独观察调用栈。 */
function ManualCallForm({ scene }: { readonly scene: Scene }) {
  const execute = useExecute();
  const [callFn, setCallFn] = useState('factorial');
  const [callArgs, setCallArgs] = useState('3');
  const [returnValue, setReturnValue] = useState('6');
  const active = isRecursionActive(scene);
  const top = scene.callStack[scene.callStack.length - 1];

  const handleCall = (event: FormEvent) => {
    event.preventDefault();
    execute({ type: 'call:call', fn: callFn, args: parseArgs(callArgs) });
  };

  return (
    <div className="op-section">
      <div className="section-head">
        <span className="section-label">手动压栈 / 弹栈</span>
        <span className="section-hint">不想写递归函数时，直接观察栈</span>
      </div>
      <form onSubmit={handleCall}>
        <div className="field-grid two">
          <label className="field">
            <span className="field-label">函数名</span>
            <input
              className="input"
              value={callFn}
              onChange={(event) => setCallFn(event.target.value)}
              placeholder="factorial"
              maxLength={40}
              aria-label="函数名"
            />
          </label>
          <label className="field">
            <span className="field-label">参数（可选）</span>
            <input
              className="input"
              value={callArgs}
              onChange={(event) => setCallArgs(event.target.value)}
              placeholder="3 或 3, 1"
              maxLength={160}
              aria-label="函数参数"
            />
          </label>
        </div>
        <button type="submit" className="btn btn-secondary btn-block" disabled={active}>
          call 压入一层
        </button>
      </form>
      <div className="inline-row">
        <input
          className="input"
          value={returnValue}
          onChange={(event) => setReturnValue(event.target.value)}
          placeholder="返回值，可留空"
          maxLength={24}
          aria-label="函数返回值"
        />
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => execute({ type: 'call:return', value: returnValue })}
          disabled={active || !top}
        >
          return 弹出一层
        </button>
      </div>
      <p className="hint">
        {top ? `当前栈顶：${formatCall(top)}` : '调用栈为空。'}手动帧只演示入栈 / 出栈，不带函数体。
      </p>
    </div>
  );
}

function NoteForm() {
  const execute = useExecute();
  const [text, setText] = useState('');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const ok = execute({ type: 'note', text });
    if (ok) setText('');
  };

  return (
    <form className="op-section note-section" onSubmit={handleSubmit}>
      <div className="section-head">
        <span className="section-label">添加注释</span>
        <span className="section-hint">不改变结构</span>
      </div>
      <label className="field">
        <span className="field-label">注释内容</span>
        <textarea
          className="input textarea"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="例如：这一层不再往下调用，开始返回。"
          rows={3}
          maxLength={200}
          aria-label="注释内容"
        />
      </label>
      <div className="inline-between">
        <span className="hint">{text.length} / 200</span>
        <button type="submit" className="btn btn-secondary">
          添加注释
        </button>
      </div>
    </form>
  );
}

/* ------------------------------ 面板 ------------------------------ */

function contextText(
  structure: StructureId,
  scene: Scene,
  instance: NamedInstance | undefined,
): string {
  const name = instance?.name ?? '';
  switch (structure) {
    case 'array': {
      const item = scene.arrays.find((entry) => entry.id === instance?.id);
      if (!item || item.items.length === 0) {
        return `${name} 为空：先设置一组元素，之后可以直接在末尾追加。`;
      }
      const values = item.items.slice(0, 7).map((entry) => entry.value);
      const suffix = item.items.length > 7 ? '…' : '';
      return `${name}：${values.join('、')}${suffix} · 长度 ${item.items.length} / 容量 ${item.capacity}`;
    }
    case 'matrix': {
      const item = scene.matrices.find((entry) => entry.id === instance?.id);
      if (!item || item.rows === 0) {
        return `${name} 为空：先填行数、列数和初始值，再点「设置二维数组」。`;
      }
      return `${name}：${item.rows} 行 × ${item.cols} 列 · 共 ${item.cells.length} 格 · 按行存储`;
    }
    case 'stack': {
      const item = scene.stacks.find((entry) => entry.id === instance?.id);
      const top = item?.items[item.items.length - 1];
      if (!item || !top) return `${name} 为空。push 会从上方压入新元素。`;
      return `${name}：栈顶「${top.value}」 · 深度 ${item.items.length}`;
    }
    case 'queue': {
      const item = scene.queues.find((entry) => entry.id === instance?.id);
      const label = item ? QUEUE_KIND_LABELS[item.kind] : '';
      const front = item?.items[0];
      if (!item || !front) return `${name}（${label}）为空。enqueue 会从队尾加入元素。`;
      return `${name}：${label} · 队首「${front.value}」 · 长度 ${item.items.length}`;
    }
    case 'tree': {
      const item = scene.trees.find((entry) => entry.id === instance?.id);
      if (!item || item.nodes.length === 0) return `${name} 为空：按层序输入节点值，null 表示空位。`;
      return `${name}：共 ${item.nodes.length} 个节点`;
    }
    case 'graph': {
      const item = scene.graphs.find((entry) => entry.id === instance?.id);
      if (!item || item.nodes.length === 0) return `${name} 为空：先添加顶点，再连接边。`;
      return `${name}：${item.nodes.length} 个顶点 · ${item.edges.length} 条边`;
    }
    case 'recursion': {
      const top = scene.callStack[scene.callStack.length - 1];
      if (!top) {
        return scene.recursionPlan
          ? '调用栈为空：点「开始递归」，第 1 次调用会压在这里。'
          : '先定义递归函数：填一个函数名，按顺序添加代码块和递归调用。';
      }
      const label = top.ordinal === undefined ? formatCall(top) : `第 ${top.ordinal} 次调用`;
      return `正在执行：${label} · 深度 ${scene.callStack.length}`;
    }
  }
}

export function OperationPanel() {
  const scene = useCurrentScene();
  const structure = useAppStore((state) => state.structure);
  const total = useAppStore((state) => state.history.frames.length);
  const [selection, setSelection] = useState<Selection>(DEFAULT_INSTANCE_IDS);

  // 执行 / 回放某一步后，操作面板跟着切到那一步操作的实例
  useEffect(() => {
    const target = scene.operation?.target;
    if (!target) return;
    const kind = kindOfInstance(scene, target);
    if (!kind) return;
    setSelection((previous) =>
      previous[kind] === target ? previous : { ...previous, [kind]: target },
    );
  }, [scene]);

  const kind: InstanceKind | null = structure === 'recursion' ? null : structure;
  const list = kind ? instancesOf(scene, kind) : [];
  const selectedId = kind ? pickInstance(list, selection[kind]) : '';
  const active = list.find((item) => item.id === selectedId);
  const context = contextText(structure, scene, active);

  const selectInstance = (id: string) => {
    if (!kind) return;
    setSelection((previous) => ({ ...previous, [kind]: id }));
  };

  const arrayInstance = scene.arrays.find((item) => item.id === selectedId);
  const matrixInstance = scene.matrices.find((item) => item.id === selectedId);
  const stackInstance = scene.stacks.find((item) => item.id === selectedId);
  const queueInstance = scene.queues.find((item) => item.id === selectedId);
  const treeInstance = scene.trees.find((item) => item.id === selectedId);
  const graphInstance = scene.graphs.find((item) => item.id === selectedId);

  return (
    <aside className="ops-card" aria-label="操作面板">
      <div className="ops-head">
        <div>
          <h2>操作面板</h2>
          <p>当前结构：{STRUCTURE_LABELS[structure]} · 按顺序下达指令</p>
        </div>
        <span className="save-badge">
          <span className="save-dot" aria-hidden="true" />
          自动保存
        </span>
      </div>

      <div className="context-strip">
        <span className="context-dot" aria-hidden="true" />
        <span className="context-text" title={context}>
          {context}
        </span>
      </div>

      {kind ? (
        <InstanceBar
          kind={kind}
          list={list}
          selectedId={selectedId}
          onSelect={selectInstance}
        />
      ) : null}

      {structure === 'array' && arrayInstance ? (
        <ArrayForm key={arrayInstance.id} instance={arrayInstance} />
      ) : null}
      {structure === 'matrix' && matrixInstance ? (
        <MatrixForm key={matrixInstance.id} instance={matrixInstance} />
      ) : null}
      {structure === 'stack' && stackInstance ? (
        <StackForm key={stackInstance.id} instance={stackInstance} />
      ) : null}
      {structure === 'queue' && queueInstance ? (
        <QueueForm key={queueInstance.id} instance={queueInstance} />
      ) : null}
      {structure === 'tree' && treeInstance ? (
        <TreeForm key={treeInstance.id} instance={treeInstance} />
      ) : null}
      {structure === 'graph' && graphInstance ? (
        <GraphForm key={graphInstance.id} instance={graphInstance} />
      ) : null}
      {structure === 'recursion' ? (
        <>
          <RecursionForm scene={scene} />
          <ManualCallForm scene={scene} />
        </>
      ) : null}

      <NoteForm />

      <div className="ops-foot">
        <span>当前共 {total} 步</span>
        <span>在历史帧上操作会截断后续步骤</span>
      </div>
    </aside>
  );
}
