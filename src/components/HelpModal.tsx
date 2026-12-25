import { Modal } from './Modal';
import { Icon, type IconName } from './Icon';
import { useI18n } from '../lib/locale';
import type { MessageKey } from '../shared/i18n';

interface HelpModalProps {
  onClose: () => void;
}

const TIPS: Array<{ icon: IconName; titleKey: MessageKey; bodyKey: MessageKey }> = [
  {
    icon: 'userPlus',
    titleKey: 'help.tipAddPeopleTitle',
    bodyKey: 'help.tipAddPeopleBody',
  },
  {
    icon: 'sprout',
    titleKey: 'help.tipLayoutTitle',
    bodyKey: 'help.tipLayoutBody',
  },
  {
    icon: 'sparkles',
    titleKey: 'help.tipArrangementsTitle',
    bodyKey: 'help.tipArrangementsBody',
  },
  {
    icon: 'search',
    titleKey: 'help.tipFilterTitle',
    bodyKey: 'help.tipFilterBody',
  },
  {
    icon: 'eye',
    titleKey: 'help.tipFoldTitle',
    bodyKey: 'help.tipFoldBody',
  },
  {
    icon: 'image',
    titleKey: 'help.tipFanTitle',
    bodyKey: 'help.tipFanBody',
  },
  {
    icon: 'calendar',
    titleKey: 'help.tipTimelineTitle',
    bodyKey: 'help.tipTimelineBody',
  },
  {
    icon: 'info',
    titleKey: 'help.tipLanguageTitle',
    bodyKey: 'help.tipLanguageBody',
  },
  {
    icon: 'save',
    titleKey: 'help.tipSavedTitle',
    bodyKey: 'help.tipSavedBody',
  },
  {
    icon: 'download',
    titleKey: 'help.tipExportTitle',
    bodyKey: 'help.tipExportBody',
  },
];

const SHORTCUTS: Array<[string, MessageKey]> = [
  ['Ctrl / ⌘ + S', 'help.shortcutSave'],
  ['Ctrl / ⌘ + Z', 'help.shortcutUndo'],
  ['Ctrl / ⌘ + Shift + Z', 'help.shortcutRedo'],
  ['F', 'help.shortcutFit'],
  ['+ / −', 'help.shortcutZoom'],
  ['?', 'help.shortcutGuide'],
  ['Esc', 'help.shortcutEsc'],
];

export function HelpModal({ onClose }: HelpModalProps) {
  const { t } = useI18n();
  return (
    <Modal
      title={t('help.title')}
      eyebrow={t('help.eyebrow')}
      subtitle={t('help.subtitle')}
      onClose={onClose}
      size="md"
      className="help-modal"
    >
      <div className="help-tips">
        {TIPS.map((tip) => (
          <div className="help-tip" key={tip.titleKey}>
            <span className="help-tip-icon">
              <Icon name={tip.icon} size={20} />
            </span>
            <div>
              <strong>{t(tip.titleKey)}</strong>
              <p>{t(tip.bodyKey)}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="help-shortcuts">
        <h3 className="inspector-section-title">{t('help.shortcutsTitle')}</h3>
        <dl>
          {SHORTCUTS.map(([keys, labelKey]) => (
            <div className="help-shortcut-row" key={keys}>
              <dt>
                <kbd>{keys}</kbd>
              </dt>
              <dd>{t(labelKey)}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="modal-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t('help.gotIt')}
        </button>
      </div>
    </Modal>
  );
}