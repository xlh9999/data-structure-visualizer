import { describe, expect, it } from 'vitest';
import { createHistory } from '../history';
import { deserializeHistory, EXPORT_VERSION, serializeHistory } from '../serialize';
import type { RecursionPlan } from '../types';
import { executeOp, mustExecute } from './helpers';

const PLAN: RecursionPlan = {
  fn: 'sum',
  vars: [{ name: 'n', kind: 'number', initial: '3', isParam: true }],
  items: [
    { kind: 'block', id: 'b1', label: '代码块1', code: ['n = n - 1'] },
    { kind: 'call', id: 'c1', label: '递归调用1', args: ['n'] },
    { kind: 'block', id: 'b2', label: '代码块2', code: ['n = n + 1'] },
  ],
};

function sampleHistory() {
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

type SerializedFrame = { id: number; scene: Record<string, unknown> };
type SerializedHistory = { frames: SerializedFrame[]; [key: string]: unknown };

function parseSerialized(text: string): SerializedHistory {
  return JSON.parse(text) as SerializedHistory;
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
    expect(scene?.trees[0]?.nodes).toHaveLength(3);
    expect(scene?.queues[0]?.kind).toBe('circular');
    expect(scene?.arrays[0]?.capacity).toBe(6);
  });

  it('导出内容包含格式标识与版本', () => {
    const parsed = parseSerialized(serializeHistory(sampleHistory()));
    expect(parsed.app).toBe('ds-visualizer');
    expect(parsed.version).toBe(EXPORT_VERSION);
    expect(Array.isArray(parsed.frames)).toBe(true);
    expect(typeof parsed.exportedAt).toBe('string');
  });

  it('非法 JSON / 错误格式 / 不支持的版本被拒绝', () => {
    expect(deserializeHistory('not json')).toBeNull();
    expect(deserializeHistory('{}')).toBeNull();
    expect(deserializeHistory('null')).toBeNull();

    const parsed = parseSerialized(serializeHistory(sampleHistory()));
    parsed.version = 99;
    expect(deserializeHistory(JSON.stringify(parsed))).toBeNull();

    parsed.version = EXPORT_VERSION;
    parsed.pointer = 999;
    expect(deserializeHistory(JSON.stringify(parsed))).toBeNull();
  });

  it('兼容 v1 导出：每种结构自动包成一个实例，缺失字段使用默认值', () => {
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
    expect(scene?.arrays).toHaveLength(1);
    expect(scene?.arrays[0]?.name).toBe('数组 1');
    expect(scene?.arrays[0]?.items).toEqual([{ id: 'a1', value: '1' }]);
    expect(scene?.arrays[0]?.capacity).toBe(8);
    expect(scene?.queues[0]?.kind).toBe('simple');
    expect(scene?.queues[0]?.capacity).toBe(6);
    expect(scene?.queues[0]?.head).toBe(0);
    expect(scene?.stacks[0]?.items).toEqual([]);
    expect(scene?.matrices[0]?.cells).toEqual([]);
    expect(scene?.trees[0]?.nodes).toEqual([]);
    expect(scene?.graphs[0]?.nodes).toEqual([]);
    expect(scene?.graphs[0]?.edges).toEqual([]);
    expect(scene?.recursionPlan).toBeNull();
    expect(scene?.callStack[0]?.exec).toBeUndefined();
  });

  it('重复帧 id、空帧、损坏场景被拒绝', () => {
    const parsed = parseSerialized(serializeHistory(sampleHistory()));

    const duplicate = JSON.parse(JSON.stringify(parsed)) as SerializedHistory;
    duplicate.frames[1]!.id = duplicate.frames[0]!.id;
    expect(deserializeHistory(JSON.stringify(duplicate))).toBeNull();

    const emptyFrames = JSON.parse(JSON.stringify(parsed)) as SerializedHistory;
    emptyFrames.frames = [];
    expect(deserializeHistory(JSON.stringify(emptyFrames))).toBeNull();

    const brokenScene = JSON.parse(JSON.stringify(parsed)) as SerializedHistory;
    brokenScene.frames[0]!.scene.arrays = 'oops';
    expect(deserializeHistory(JSON.stringify(brokenScene))).toBeNull();
  });

  it('树与图结构被破坏时拒绝导入', () => {
    const parsed = parseSerialized(serializeHistory(sampleHistory()));

    const danglingChild = JSON.parse(JSON.stringify(parsed)) as SerializedHistory;
    const treeFrame = danglingChild.frames.find((frame) => {
      const trees = frame.scene.trees as Array<{ nodes: unknown[] }> | undefined;
      return Boolean(trees?.some((tree) => tree.nodes.length > 0));
    });
    expect(treeFrame).toBeTruthy();
    if (treeFrame) {
      const trees = treeFrame.scene.trees as Array<{ nodes: Array<Record<string, unknown>> }>;
      trees[0]!.nodes[0]!.leftId = 't999';
      expect(deserializeHistory(JSON.stringify(danglingChild))).toBeNull();
    }

    const badEdge = JSON.parse(JSON.stringify(parsed)) as SerializedHistory;
    const graphFrame = badEdge.frames.find((frame) => {
      const graphs = frame.scene.graphs as Array<{ nodes: unknown[] }> | undefined;
      return Boolean(graphs?.some((graph) => graph.nodes.length > 0));
    });
    expect(graphFrame).toBeTruthy();
    if (graphFrame) {
      const graphs = graphFrame.scene.graphs as Array<{
        nodes: Array<{ id: string }>;
        edges: unknown[];
      }>;
      graphs[0]!.edges = [
        { id: 'e1', from: graphs[0]!.nodes[0]!.id, to: 'g999', directed: true },
      ];
      expect(deserializeHistory(JSON.stringify(badEdge))).toBeNull();
    }
  });

  it('导入时校准 seq，避免新元素 id 与已有 id 冲突', () => {
    const history = createHistory();
    const parsed = parseSerialized(serializeHistory(history));
    const scene = parsed.frames[0]!.scene as {
      seq: number;
      arrays: Array<{ items: Array<{ id: string; value: string }> }>;
    };
    scene.arrays[0]!.items = [{ id: 'a9', value: 'x' }];
    scene.seq = 1;

    const imported = deserializeHistory(JSON.stringify(parsed));
    expect(imported).not.toBeNull();
    if (!imported) return;
    expect(imported.frames[0]?.scene.seq).toBe(10);

    const result = executeOp(imported, { type: 'array:insert', index: 1, value: 'y' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const items = result.frame.scene.arrays[0]!.items;
    expect(items[1]?.id).toBe('a10');
    expect(new Set(items.map((item) => item.id)).size).toBe(2);
  });

  it('导入时把树、图、调用帧的 id 也算进 seq', () => {
    const history = createHistory();
    const parsed = parseSerialized(serializeHistory(history));
    const scene = parsed.frames[0]!.scene as {
      seq: number;
      trees: Array<{ nodes: unknown[] }>;
      graphs: Array<{ nodes: unknown[] }>;
    };
    scene.trees[0]!.nodes = [
      { id: 't20', value: 'A', parentId: null, leftId: null, rightId: null },
    ];
    scene.graphs[0]!.nodes = [{ id: 'g30', value: 'S' }];
    scene.seq = 1;

    const imported = deserializeHistory(JSON.stringify(parsed));
    expect(imported?.frames[0]?.scene.seq).toBe(31);
  });

  it('多实例可以完整往返', () => {
    let history = createHistory();
    history = mustExecute(history, { type: 'array:set', values: '1, 2' });
    history = mustExecute(history, { type: 'instance:add', kind: 'array', name: '备用数组' });
    const secondId = history.frames[history.frames.length - 1]!.scene.arrays[1]!.id;
    history = mustExecute(history, {
      type: 'array:set',
      target: secondId,
      values: '9, 8, 7',
      capacity: 5,
    });

    const imported = deserializeHistory(serializeHistory(history));
    expect(imported).toEqual(history);
    const scene = imported!.frames[imported!.pointer]!.scene;
    expect(scene.arrays).toHaveLength(2);
    expect(scene.arrays[1]?.name).toBe('备用数组');
    expect(scene.arrays[1]?.items.map((item) => item.value)).toEqual(['9', '8', '7']);
    expect(scene.arrays[1]?.capacity).toBe(5);
  });

  it('实例 id 重复时拒绝导入', () => {
    const parsed = parseSerialized(serializeHistory(createHistory()));
    const scene = parsed.frames[0]!.scene as { arrays: Array<{ id: string }> };
    scene.arrays[0]!.id = 'n2';
    expect(deserializeHistory(JSON.stringify(parsed))).toBeNull();
  });
});
