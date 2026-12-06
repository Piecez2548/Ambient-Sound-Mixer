// Windows app: the last update didn't install (the app started again on the old version).
// Offers to try again, or to download the installer and run it by hand.
import { Modal } from './Modal';
import { useI18n } from '../i18n';
import { APP_VERSION } from '../lib/version';
import { RELEASES_URL, type UpdateState } from '../state/useUpdate';

export function UpdateFailed({ update, onNotify }: { update: UpdateState; onNotify: (msg: string) => void }) {
  const { t } = useI18n();
  if (!update.failed) return null;
  const retry = async () => {
    onNotify(t('update.retrying'));
    const result = await update.retry();
    // "installing": the app closes and the new version starts.
    if (result === 'latest') onNotify(t('update.latest'));
    if (result === 'error') onNotify(t('update.retryError'));
  };
  return (
    <Modal title={t('update.failedTitle')} onClose={update.dismiss}>
      <div className="confirm-dialog update-failed">
        <p>{t('update.failedBody', { v: update.failed, cur: APP_VERSION })}</p>
        <div className="import-actions">
          <button type="button" className="btn-outline" onClick={update.dismiss}>
            {t('update.later')}
          </button>
          <a className="btn-outline" href={RELEASES_URL} target="_blank" rel="noreferrer" onClick={update.dismiss}>
            {t('update.download')}
          </a>
          <button type="button" className="btn-primary" autoFocus onClick={retry}>
            {t('update.retry')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
