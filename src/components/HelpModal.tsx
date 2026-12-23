import { Modal } from './Modal';
import { Icon, type IconName } from './Icon';

interface HelpModalProps {
  onClose: () => void;
}

const TIPS: Array<{ icon: IconName; title: string; body: string }> = [
  {
    icon: 'userPlus',
    title: 'Add people your way',
    body: 'Use “Add person” for a new card, or right-click any card (or tap its ••• button) to add a partner, child or parent. Adding a child lets you enter several children at once — just names and sex (female or male) — and edit each one separately afterwards. You can always switch to “Link someone already in the tree” instead of creating a duplicate.',
  },
  {
    icon: 'sprout',
    title: 'Let the layout do the work',
    body: 'Each generation gets its own row, with parents centered above their children, siblings side by side in the order you entered them, and partners next to each other. The diagram grows horizontally when a family is wide — that is intentional, because it keeps every relationship easy to follow. Where two connector lines cross, a small bridge makes the crossing clear. Nothing is ever dragged into place by hand.',
  },
  {
    icon: 'save',
    title: 'Saved as you go',
    body: 'Every change is written to your own server within a second. The status under the tree name shows whether everything is saved, and Undo (Ctrl/⌘ Z) covers up to 80 steps.',
  },
  {
    icon: 'download',
    title: 'Export something beautiful',
    body: 'Export a high-resolution PNG, a single-page PDF poster, or an SVG vector. The title, legend and living/deceased colours are included, and the same layout you see in the editor is what gets exported.',
  },
];

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl / ⌘ + S', 'Save now'],
  ['Ctrl / ⌘ + Z', 'Undo'],
  ['Ctrl / ⌘ + Shift + Z', 'Redo'],
  ['F', 'Fit the whole tree on screen'],
  ['+ / −', 'Zoom in / out'],
  ['?', 'Open this guide'],
  ['Esc', 'Close a dialog, menu or the details panel'],
];

export function HelpModal({ onClose }: HelpModalProps) {
  return (
    <Modal
      title="How Rootline works"
      eyebrow="QUICK GUIDE"
      subtitle="A calm place to draw your family history. Here is everything you need to get going."
      onClose={onClose}
      size="md"
      className="help-modal"
    >
      <div className="help-tips">
        {TIPS.map((tip) => (
          <div className="help-tip" key={tip.title}>
            <span className="help-tip-icon">
              <Icon name={tip.icon} size={20} />
            </span>
            <div>
              <strong>{tip.title}</strong>
              <p>{tip.body}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="help-shortcuts">
        <h3 className="inspector-section-title">Keyboard shortcuts</h3>
        <dl>
          {SHORTCUTS.map(([keys, label]) => (
            <div className="help-shortcut-row" key={keys}>
              <dt>
                <kbd>{keys}</kbd>
              </dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="modal-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Got it
        </button>
      </div>
    </Modal>
  );
}