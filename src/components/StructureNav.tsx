import type { StructureId } from '../engine/format';
import { STRUCTURE_LABELS } from '../engine/format';
import { useAppStore, useCurrentScene } from '../store/useAppStore';

const STRUCTURES: readonly StructureId[] = [
  'array',
  'matrix',
  'stack',
  'queue',
  'tree',
  'graph',
  'recursion',
];

const TONES: Record<StructureId, string> = {
  array: 'tone-array',
  matrix: 'tone-matrix',
  stack: 'tone-stack',
  queue: 'tone-queue',
  tree: 'tone-tree',
  graph: 'tone-graph',
  recursion: 'tone-call',
};

export function StructureNav() {
  const structure = useAppStore((state) => state.structure);
  const setStructure = useAppStore((state) => state.setStructure);
  const follow = useAppStore((state) => state.follow);
  const setFollow = useAppStore((state) => state.setFollow);
  const scene = useCurrentScene();

  const counts: Record<StructureId, number> = {
    array: scene.arrays.length,
    matrix: scene.matrices.length,
    stack: scene.stacks.length,
    queue: scene.queues.length,
    tree: scene.trees.length,
    graph: scene.graphs.length,
    recursion: scene.callStack.length,
  };

  const tips: Record<StructureId, string> = {
    array: `只看${STRUCTURE_LABELS.array}（共 ${counts.array} 个实例）`,
    matrix: `只看${STRUCTURE_LABELS.matrix}（共 ${counts.matrix} 个实例）`,
    stack: `只看${STRUCTURE_LABELS.stack}（共 ${counts.stack} 个实例）`,
    queue: `只看${STRUCTURE_LABELS.queue}（共 ${counts.queue} 个实例）`,
    tree: `只看${STRUCTURE_LABELS.tree}（共 ${counts.tree} 个实例）`,
    graph: `只看${STRUCTURE_LABELS.graph}（共 ${counts.graph} 个实例）`,
    recursion: `只看${STRUCTURE_LABELS.recursion}（调用栈深度 ${counts.recursion}）`,
  };

  return (
    <nav className="structure-nav" aria-label="选择要展示的数据结构">
      <div className="structure-tabs" role="tablist">
        {STRUCTURES.map((id) => {
          const active = structure === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`structure-tab ${TONES[id]}${active ? ' is-active' : ''}`}
              onClick={() => setStructure(id)}
              title={tips[id]}
            >
              <span className="structure-dot" aria-hidden="true" />
              <span className="structure-name">{STRUCTURE_LABELS[id]}</span>
              <span className="structure-count">{counts[id]}</span>
            </button>
          );
        })}
      </div>

      <label className="follow-toggle" title="开启后，播放或执行操作时自动切换到对应的结构">
        <input
          type="checkbox"
          checked={follow}
          onChange={(event) => setFollow(event.target.checked)}
        />
        <span>跟随步骤</span>
      </label>
    </nav>
  );
}
