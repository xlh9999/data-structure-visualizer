import { describe, expect, it } from 'vitest';
import { buildDemoHistory, DEMO_GRAPH_EDGES, DEMO_STEPS } from '../demo';
import { createHistory, executeOperation, getCurrentFrame, goToLast } from '../history';
import { runRecursion } from '../recursion';

const RECURSION_STEPS = 10;

describe('内置示例', () => {
  it('所有示例操作都能成功生成帧，递归会被自动展开', () => {
    let history = createHistory();
    let recursionSteps = 0;

    for (const step of DEMO_STEPS) {
      const result = executeOperation(history, step);
      if (!result.ok) throw new Error(`示例步骤 ${step.type} 失败：${result.error}`);
      history = result.history;
      if (step.type === 'recursion:start') {
        const run = runRecursion(history);
        expect(run.complete).toBe(true);
        recursionSteps = run.steps;
        history = run.history;
      }
    }

    expect(recursionSteps).toBe(RECURSION_STEPS);
    expect(history.frames).toHaveLength(DEMO_STEPS.length + 1 + RECURSION_STEPS);
  });

  it('构建出的历史停在第一帧，且每一帧的 id 唯一、递增', () => {
    const history = buildDemoHistory();
    expect(history.pointer).toBe(0);
    expect(history.frames).toHaveLength(
      DEMO_STEPS.length + 1 + RECURSION_STEPS + DEMO_GRAPH_EDGES.length + 1,
    );
    expect(history.frames[0]?.scene.arrays[0]!.items).toEqual([]);
    expect(history.frames[0]?.scene.trees[0]!.nodes).toEqual([]);

    const ids = history.frames.map((frame) => frame.id);
    expect(new Set(ids).size).toBe(ids.length);
    const sorted = [...ids].sort((a, b) => a - b);
    expect(ids).toEqual(sorted);
    expect(history.nextFrameId).toBe(ids[ids.length - 1]! + 1);
  });

  it('最终状态覆盖数组、栈、循环队列、树、图，并完成递归返回', () => {
    const history = buildDemoHistory();
    const scene = getCurrentFrame(goToLast(history)).scene;

    expect(scene.arrays[0]!.items.map((item) => item.value)).toEqual(['4', '9', '3', '8']);
    expect(scene.arrays[0]!.capacity).toBe(6);
    expect(scene.stacks[0]!.items.map((item) => item.value)).toEqual(['A']);
    expect(scene.queues[0]!.kind).toBe('circular');
    expect(scene.queues[0]!.capacity).toBe(4);
    expect(scene.queues[0]!.items.map((item) => item.value)).toEqual(['任务一', '任务二', '任务三']);
    expect(scene.trees[0]!.nodes.map((node) => node.value)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'L2']);
    expect(scene.callStack).toEqual([]);
    expect(scene.recursionPlan?.fn).toBe('sum');
    expect(scene.graphs[0]!.nodes.map((node) => node.value)).toEqual(['S', 'A', 'B', 'C']);
    expect(scene.graphs[0]!.edges).toHaveLength(DEMO_GRAPH_EDGES.length);
    expect(scene.graphs[0]!.edges.filter((edge) => edge.directed)).toHaveLength(3);
    expect(scene.description).toContain('示例结束');
  });

  it('示例中的递归过程可以在时间轴上逐步回放', () => {
    const history = buildDemoHistory();
    const startIndex = history.frames.findIndex(
      (frame) => frame.scene.operation?.type === 'recursion:start',
    );
    expect(startIndex).toBeGreaterThan(0);

    const startFrame = history.frames[startIndex]!;
    expect(startFrame.scene.callStack[0]?.fn).toBe('sum');
    expect(startFrame.scene.recursionPlan?.items.map((item) => item.label)).toEqual([
      '代码块1',
      '递归调用1',
      '代码块2',
    ]);

    const deepest = history.frames
      .slice(startIndex, startIndex + RECURSION_STEPS + 1)
      .reduce((best, frame) =>
        frame.scene.callStack.length > best.scene.callStack.length ? frame : best,
      );
    // 最深的一层是第 3 次调用
    expect(deepest.scene.callStack.map((frame) => frame.ordinal)).toEqual([1, 2, 3]);

    const finished = history.frames[startIndex + RECURSION_STEPS]!;
    expect(finished.scene.callStack).toEqual([]);
    expect(finished.scene.callReturn?.value).toBe('1');
  });
});
