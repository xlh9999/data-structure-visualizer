import { describe, expect, it } from 'vitest';
import { createHistory, executeOperation } from '../history';
import { deserializeHistory, EXPORT_VERSION, serializeHistory } from '../serialize';
import type { History, Operation, RecursionPlan } from '../types';

const PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [{ name: 'n', kind: 'number', initial: '3', isParam: true }],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['n = n - 1'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['n = n + 1'] },
  ],
};

function mustExecute(history: History, op: Operation): History {
  const result = executeOperation(history, op);
  if (!result.ok) throw new Error(result.error);
  return result.history;
}

function sampleHistory(): History {
  let history = createHistory();
  history = mustExecute(history, { type: 'array:set', values: '3, 1, 4', capacity: 6 });
  history = mustExecute(history, { type: 'stack:push', value: 'A' });
  history = mustExecute(history, { type: 'queue:configure', kind: 'circular', capacity: 4 });
  history = mustExecute(history, { type: 'queue:enqueue', value: 'Q' });
  history = mustExecute(history, { type: 'graph:addNode', value: 'S' });
  history = mustExecute(history, { type: 'call:call', fn: 'f', args: ['1', '2'] });
  history = mustExecute(history, { type: 'call:return', value: 'ok' });
  // 递归需要空调用栈，所以放在普通调用返回之后
  history = mustExecute(history, { type: 'tree:set', values: 'A, B, C' });
  history = mustExecute(history, { type: 'recursion:define', plan: PLAN });
  history = mustExecute(history, { type: 'recursion:start' });
  history = mustExecute(history, { type: 'recursion:step' });
  history = mustExecute(history, { type: 'recursion:step' });
  return history;
}

describe('导出 / 导入 JSON', () => {
  it('完整往返：帧、指针、结构内容保持一致', () => {
    const history = sampleHistory();
    const text = serializeHistory(history);
    const imported = deserializeHistory(text);
    expect(imported).not.toBeNull();
    expect(imported).toEqual(history);
    expect(imported?.frames).toHaveLength(history.frames.length);
    expect(imported?.pointer).toBe(history.pointer);
  });

  it('递归定义与栈帧的步骤状态可以往返', () => {
    const history = sampleHistory();
    const imported = deserializeHistory(serializeHistory(history));
    const scene = imported?.frames[imported.frames.length - 1]?.scene;
    const frame = scene?.callStack[0];
    expect(scene?.recursionPlan).toEqual(PLAN);
    expect(frame?.vars).toEqual({ n: 2 });
    expect(frame?.exec?.index).toBe(2);
    expect(scene?.heap).toBeDefined();
    expect(scene?.tree).toHaveLength(3);
    expect(scene?.queueKind).toBe('circular');
    expect(scene?.arrayCapacity).toBe(6);
  });

  it('导出内容包含格式标识与版本', () => {
    const parsed = JSON.parse(serializeHistory(sampleHistory())) as Record<string, unknown>;
    expect(parsed.app).toBe('ds-visualizer');
    expect(parsed.version).toBe(EXPORT_VERSION);
    expect(Array.isArray(parsed.frames)).toBe(true);
    expect(typeof parsed.exportedAt).toBe('string');
  });

  it('非法 JSON / 错误格式 / 不支持的版本被拒绝', () => {
    expect(deserializeHistory('not json')).toBeNull();
    expect(deserializeHistory('{}')).toBeNull();
    expect(deserializeHistory('null')).toBeNull();

    const parsed = JSON.parse(serializeHistory(sampleHistory())) as Record<string, unknown>;
    parsed.version = 99;
    expect(deserializeHistory(JSON.stringify(parsed))).toBeNull();

    parsed.version = EXPORT_VERSION;
    parsed.pointer = 999;
    expect(deserializeHistory(JSON.stringify(parsed))).toBeNull();
  });

  it('兼容 v1 导出：缺失字段使用默认值', () => {
    const v1 = {
      app: 'ds-visualizer',
      version: 1,
      pointer: 0,
      nextFrameId: 2,
      frames: [
        {
          id: 1,
          scene: {
            seq: 2,
            array: [{ id: 'a1', value: '1' }],
            stack: [],
            queue: [],
            callStack: [{ id: 'c1', fn: 'main', args: [] }],
            highlight: null,
            operation: null,
            description: '旧版本帧',
            callReturn: null,
          },
        },
      ],
    };
    const imported = deserializeHistory(JSON.stringify(v1));
    expect(imported).not.toBeNull();
    const scene = imported?.frames[0]?.scene;
    expect(scene?.arrayCapacity).toBe(8);
    expect(scene?.queueKind).toBe('simple');
    expect(scene?.queueCapacity).toBe(6);
    expect(scene?.queueHead).toBe(0);
    expect(scene?.tree).toEqual([]);
    expect(scene?.graphNodes).toEqual([]);
    expect(scene?.graphEdges).toEqual([]);
    expect(scene?.recursionPlan).toBeNull();
    expect(scene?.callStack[0]?.exec).toBeUndefined();
  });

  it('重复帧 id、空帧、损坏场景被拒绝', () => {
    const parsed = JSON.parse(serializeHistory(sampleHistory())) as {
      frames: Array<{ id: number; scene: Record<string, unknown> }>;
      [key: string]: unknown;
    };

    const duplicate = JSON.parse(JSON.stringify(parsed)) as typeof parsed;
    duplicate.frames[1]!.id = duplicate.frames[0]!.id;
    expect(deserializeHistory(JSON.stringify(duplicate))).toBeNull();

    const emptyFrames = JSON.parse(JSON.stringify(parsed)) as typeof parsed;
    emptyFrames.frames = [];
    expect(deserializeHistory(JSON.stringify(emptyFrames))).toBeNull();

    const brokenScene = JSON.parse(JSON.stringify(parsed)) as typeof parsed;
    brokenScene.frames[0]!.scene.array = 'oops';
    expect(deserializeHistory(JSON.stringify(brokenScene))).toBeNull();
  });

  it('树与图结构被破坏时拒绝导入', () => {
    const parsed = JSON.parse(serializeHistory(sampleHistory())) as {
      frames: Array<{ id: number; scene: Record<string, unknown> }>;
    };

    const danglingChild = JSON.parse(JSON.stringify(parsed)) as typeof parsed;
    const treeScene = danglingChild.frames.find(
      (frame) => Array.isArray(frame.scene.tree) && (frame.scene.tree as unknown[]).length > 0,
    );
    expect(treeScene).toBeTruthy();
    if (treeScene) {
      const tree = treeScene.scene.tree as Array<Record<string, unknown>>;
      tree[0]!.leftId = 't999';
      expect(deserializeHistory(JSON.stringify(danglingChild))).toBeNull();
    }

    const badEdge = JSON.parse(JSON.stringify(parsed)) as typeof parsed;
    const graphFrame = badEdge.frames.find(
      (frame) => Array.isArray(frame.scene.graphNodes) && (frame.scene.graphNodes as unknown[]).length > 0,
    );
    expect(graphFrame).toBeTruthy();
    if (graphFrame) {
      graphFrame.scene.graphEdges = [
        { id: 'e1', from: 'g1', to: 'g999', directed: true },
      ];
      expect(deserializeHistory(JSON.stringify(badEdge))).toBeNull();
    }
  });

  it('导入时校准 seq，避免新元素 id 与已有 id 冲突', () => {
    const history = createHistory();
    const parsed = JSON.parse(serializeHistory(history)) as {
      frames: Array<{ scene: { seq: number; array: Array<{ id: string; value: string }> } }>;
    };
    parsed.frames[0]!.scene.array = [{ id: 'a9', value: 'x' }];
    parsed.frames[0]!.scene.seq = 1;

    const imported = deserializeHistory(JSON.stringify(parsed));
    expect(imported).not.toBeNull();
    if (!imported) return;
    expect(imported.frames[0]?.scene.seq).toBe(10);

    const result = executeOperation(imported, { type: 'array:insert', index: 1, value: 'y' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const inserted = result.frame.scene.array[1];
    expect(inserted?.id).toBe('a10');
    expect(new Set(result.frame.scene.array.map((item) => item.id)).size).toBe(2);
  });

  it('导入时把树、图、调用帧的 id 也算进 seq', () => {
    const history = createHistory();
    const parsed = JSON.parse(serializeHistory(history)) as {
      frames: Array<{ scene: Record<string, unknown> }>;
    };
    parsed.frames[0]!.scene.tree = [
      { id: 't20', value: 'A', parentId: null, leftId: null, rightId: null },
    ];
    parsed.frames[0]!.scene.graphNodes = [{ id: 'g30', value: 'S' }];
    parsed.frames[0]!.scene.seq = 1;

    const imported = deserializeHistory(JSON.stringify(parsed));
    expect(imported?.frames[0]?.scene.seq).toBe(31);
  });
});
