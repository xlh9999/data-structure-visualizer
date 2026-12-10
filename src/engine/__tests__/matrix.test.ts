import { describe, expect, it } from 'vitest';
import { createHistory, executeOperation } from '../history';
import { applyOperation, matrixAddress } from '../operations';
import { createEmptyScene } from '../scene';
import { deserializeHistory, serializeHistory } from '../serialize';
import type { Operation, Scene } from '../types';

function mustApply(scene: Scene, op: Operation): Scene {
  const result = applyOperation(scene, op);
  if (!result.ok) throw new Error(result.error);
  return result.scene;
}

function expectFailure(scene: Scene, op: Operation, fragment: string): void {
  const result = applyOperation(scene, op);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain(fragment);
}

function filled(rows = 3, cols = 4): Scene {
  const values = Array.from({ length: rows * cols }, (_, index) => String(index + 1));
  return mustApply(createEmptyScene(), {
    type: 'matrix:set',
    rows,
    cols,
    values: values.join(' '),
  });
}

/** 把矩阵按行取成值数组，方便断言。 */
function values(scene: Scene): string[] {
  return scene.matrix.map((cell) => cell.value);
}

describe('二维数组：设置', () => {
  it('按行优先铺满指定行列', () => {
    const scene = filled();
    expect(scene.matrixRows).toBe(3);
    expect(scene.matrixCols).toBe(4);
    expect(scene.matrix).toHaveLength(12);
    expect(values(scene)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
    ]);
    expect(new Set(scene.matrix.map((cell) => cell.id)).size).toBe(12);
    expect(scene.description).toContain('3 行 × 4 列');
    expect(scene.description).toContain('按行存储');
  });

  it('值不够时其余格子留空，支持斜杠和换行分隔', () => {
    const scene = mustApply(createEmptyScene(), {
      type: 'matrix:set',
      rows: 2,
      cols: 3,
      values: '1 2 / 3',
    });
    expect(values(scene)).toEqual(['1', '2', '3', '', '', '']);
  });

  it('行列数与值的数量有上限', () => {
    expectFailure(
      createEmptyScene(),
      { type: 'matrix:set', rows: 0, cols: 3, values: '1' },
      '至少为 1',
    );
    expectFailure(
      createEmptyScene(),
      { type: 'matrix:set', rows: 13, cols: 2, values: '1' },
      '行数最多',
    );
    expectFailure(
      createEmptyScene(),
      { type: 'matrix:set', rows: 2, cols: 2, values: '1 2 3 4 5' },
      '最多 4 个值',
    );
  });

  it('地址按行优先计算', () => {
    const scene = filled();
    expect(matrixAddress(0, 0, scene.matrixCols)).toBe(1000);
    expect(matrixAddress(0, 3, scene.matrixCols)).toBe(1012);
    expect(matrixAddress(1, 0, scene.matrixCols)).toBe(1016);
    expect(matrixAddress(2, 3, scene.matrixCols)).toBe(1044);
  });
});

describe('二维数组：修改', () => {
  it('改写单元格，id 不变、地址不变', () => {
    const scene = filled();
    const before = scene.matrix[1 * 4 + 2]!;
    const next = mustApply(scene, {
      type: 'matrix:update',
      row: 1,
      col: 2,
      value: 'X',
    });
    const after = next.matrix[1 * 4 + 2]!;
    expect(after.id).toBe(before.id);
    expect(after.value).toBe('X');
    expect(next.description).toContain('a[1][2]');
    expect(next.description).toContain('1024');
  });

  it('行列越界与空值会被拒绝', () => {
    const scene = filled();
    expectFailure(scene, { type: 'matrix:update', row: 3, col: 0, value: '1' }, '行号需在');
    expectFailure(scene, { type: 'matrix:update', row: 0, col: 4, value: '1' }, '列号需在');
    expectFailure(scene, { type: 'matrix:update', row: 0, col: 0, value: '  ' }, '不能为空');
    expectFailure(
      createEmptyScene(),
      { type: 'matrix:update', row: 0, col: 0, value: '1' },
      '还是空的',
    );
  });
});

describe('二维数组：插入与删除行列', () => {
  it('插入一行：新行在最前，旧行整体下移', () => {
    const scene = filled();
    const next = mustApply(scene, { type: 'matrix:insertRow', row: 0 });
    expect(next.matrixRows).toBe(4);
    expect(next.matrixCols).toBe(4);
    expect(values(next)).toEqual([
      '', '', '', '',
      '1', '2', '3', '4',
      '5', '6', '7', '8',
      '9', '10', '11', '12',
    ]);
    expect(next.description).toContain('第 0 行前插入一行');
  });

  it('插入一行：插在中间只影响下面的行', () => {
    const scene = filled();
    const next = mustApply(scene, { type: 'matrix:insertRow', row: 1 });
    expect(values(next).slice(0, 4)).toEqual(['1', '2', '3', '4']);
    expect(values(next).slice(4, 8)).toEqual(['', '', '', '']);
    expect(values(next).slice(8, 12)).toEqual(['5', '6', '7', '8']);
  });

  it('删除一行：后面的行整体上移', () => {
    const scene = filled();
    const next = mustApply(scene, { type: 'matrix:deleteRow', row: 1 });
    expect(next.matrixRows).toBe(2);
    expect(values(next)).toEqual(['1', '2', '3', '4', '9', '10', '11', '12']);
  });

  it('插入一列：每行都在同一位置插入空格', () => {
    const scene = filled();
    const next = mustApply(scene, { type: 'matrix:insertCol', col: 1 });
    expect(next.matrixCols).toBe(5);
    expect(values(next)).toEqual([
      '1', '', '2', '3', '4',
      '5', '', '6', '7', '8',
      '9', '', '10', '11', '12',
    ]);
  });

  it('删除一列：每行都删掉同一列', () => {
    const scene = filled();
    const next = mustApply(scene, { type: 'matrix:deleteCol', col: 0 });
    expect(next.matrixCols).toBe(3);
    expect(values(next)).toEqual(['2', '3', '4', '6', '7', '8', '10', '11', '12']);
  });

  it('至少保留一行一列，插入位置也有范围', () => {
    const one = filled(1, 1);
    expectFailure(one, { type: 'matrix:deleteRow', row: 0 }, '至少保留一行');
    expectFailure(one, { type: 'matrix:deleteCol', col: 0 }, '至少保留一列');

    const scene = filled();
    expectFailure(scene, { type: 'matrix:insertRow', row: 4 }, '插入位置需在');
    expectFailure(scene, { type: 'matrix:insertCol', col: 5 }, '插入位置需在');
    expectFailure(scene, { type: 'matrix:deleteRow', row: 3 }, '行号需在');
    expectFailure(scene, { type: 'matrix:deleteCol', col: 4 }, '列号需在');
  });
});

describe('二维数组：保存与导入', () => {
  it('导出再导入后行列、值与单元 id 都不变', () => {
    let history = createHistory();
    for (const op of [
      { type: 'matrix:set', rows: 2, cols: 2, values: '1 2 3 4' },
      { type: 'matrix:update', row: 0, col: 1, value: 'X' },
      { type: 'matrix:insertRow', row: 1 },
    ] as const) {
      const result = executeOperation(history, op);
      if (!result.ok) throw new Error(result.error);
      history = result.history;
    }

    const scene = history.frames[history.frames.length - 1]!.scene;
    const restored = deserializeHistory(serializeHistory(history));
    expect(restored).not.toBeNull();
    const restoredScene = restored!.frames[restored!.pointer]!.scene;
    expect(restoredScene.matrixRows).toBe(scene.matrixRows);
    expect(restoredScene.matrixCols).toBe(scene.matrixCols);
    expect(restoredScene.matrix).toEqual(scene.matrix);
  });
});
