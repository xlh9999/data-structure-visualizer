import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import App from '../../App';
import { OperationPanel } from '../../components/OperationPanel';
import { Stage } from '../../components/Stage';
import { applyOperation } from '../operations';
import { createEmptyScene } from '../scene';
import type { Operation, Scene } from '../types';

function mustApply(scene: Scene, op: Operation): Scene {
  const result = applyOperation(scene, op);
  if (!result.ok) throw new Error(result.error);
  return result.scene;
}

describe('界面冒烟', () => {
  it('整页可以渲染', () => {
    const html = renderToString(<App />);
    expect(html).toContain('操作面板');
  });

  it('多实例场景会渲染出两个数组面板', () => {
    let scene = mustApply(createEmptyScene(), {
      type: 'array:set',
      target: 'n1',
      values: '1, 2',
    });
    scene = mustApply(scene, { type: 'instance:add', kind: 'array' });
    scene = mustApply(scene, {
      type: 'array:set',
      target: scene.arrays[1]!.id,
      values: '9, 8, 7',
    });

    const stage = renderToString(<Stage scene={scene} />);
    expect(stage).toContain('数组 1');
    expect(stage).toContain('数组 2');

    const panel = renderToString(<OperationPanel />);
    expect(panel).toContain('＋ 新建');
  });
});
