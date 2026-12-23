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
    body: 'In Generations mode each generation gets its own row, with siblings side by side in the order you entered them and partners next to each other. Every parent block sits centred over its children’s own cards — exactly over an only child, so a single child link drops straight down — and families leave empty space between them instead of squeezing every link. A child shared by two far-apart families is a complex connection, so that one link is allowed to stay long. The diagram grows horizontally as needed. Click a person to highlight all of their links (parents, partner and children), or click any connecting line to highlight just that connection and the people at both ends; click the background or press Esc to clear. Where two connector lines cross, a small bridge makes the crossing clear. Nothing is ever dragged into place by hand.',
  },
  {
    icon: 'sparkles',
    title: 'Three ways to arrange the tree',
    body: 'Use the Layout menu above the tree to switch arrangements at any time. Generations is the classic row chart. Compact families ignores generation rows: every parent and its children are grouped into a wrapped family cluster, and the clusters are packed together with links between them. Centered tree also ignores generations and packs the whole family around one compact centre. Your choice is remembered in this browser, and exports always use the arrangement currently on screen.',
  },
  {
    icon: 'eye',
    title: 'Fold branches you do not need right now',
    body: 'Every parent couple (or single parent) with children has a small − button on its connector just below the cards. Click it to fold that family: the children, their partners and everything below them leave the diagram, the remaining families close up and the tree is drawn again. A +N pill shows how many people are hidden there — click it to open the branch again. Fold as many families as you like, or use Show all above the tree to reopen everything. Folded branches are saved with the project (Undo steps back through folds too). Picking a hidden person from search or the details panel unfolds their branch automatically. The fold buttons never appear in exports, and exports contain exactly the branches that are open.',
  },
  {
    icon: 'image',
    title: 'Export an ancestor fan chart',
    body: 'Open Export and switch to Ancestor fan chart. Search for any person in the tree and Rootline traces their parents, grandparents and earlier ancestors up every branch. Dad’s side sits in blue on the left of the semicircular fan, Mom’s side in terracotta on the right, one ring per generation, with names and years, photos where available and dashed placeholders for missing parents. On thin outer rings the names are rotated to run along the wedge — and shorten to the first name when a wedge is too narrow — so old ancestors stay named. Choose All ancestors (the default, up to nine rings) or limit the Generations menu, then export PNG, PDF or SVG.',
  },
  {
    icon: 'calendar',
    title: 'Export a life timeline',
    body: 'Open Export and switch to Life timeline. Everyone with a recorded birth or death year gets a row on one shared year axis, ordered by birth year: a dot for a single known date (green living, rose deceased) and a horizontal bar from birth to death when both years are known. Years sit in their own column beside each name, the axis picks a tidy tick step (repeated every 24 rows on long sheets) and a dashed Today line shows where the present falls. Export it as PNG, PDF or SVG just like the tree.',
  },
  {
    icon: 'save',
    title: 'Saved as you go',
    body: 'Every change is written to your own server within a second. The status under the tree name shows whether everything is saved, and Undo (Ctrl/⌘ Z) covers up to 80 steps.',
  },
  {
    icon: 'download',
    title: 'Export something beautiful',
    body: 'Export the whole tree, an ancestor fan chart or a life timeline as a high-resolution PNG, a single-page PDF or an SVG vector. The title, legend and living/deceased colours are included, and the tree export always matches the layout and folded branches you see in the editor.',
  },
];

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl / ⌘ + S', 'Save now'],
  ['Ctrl / ⌘ + Z', 'Undo'],
  ['Ctrl / ⌘ + Shift + Z', 'Redo'],
  ['F', 'Fit the whole tree on screen'],
  ['+ / −', 'Zoom in / out'],
  ['?', 'Open this guide'],
  ['Esc', 'Close a dialog/menu, clear a link highlight, or close the details panel'],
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