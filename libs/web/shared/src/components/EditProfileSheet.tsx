import { useRef, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Gender } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { apiSend } from '@cc/web-data-access/client';
import { ChoiceGroup, ChoiceItem } from '@cc/web-ui/components/ChoiceGroup';
import type { AccountMenuUser } from './AccountMenu';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { AvatarCropModal } from '@cc/web-ui/components/AvatarCropModal';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';

export function EditProfileSheet({ user: u, onClose }: { user: AccountMenuUser; onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState(u.name);
  const [gender, setGender] = useState<Gender | null>(u.gender ?? null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);

  const handlePhotoFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCropSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const update = async (changes: { avatarUrl: string | null } | { name: string; gender: Gender | null }) => {
    setError(null);
    try {
      await apiSend('/api/me', 'PATCH', changes);
      await Promise.all(
        ['me', 'trips', 'trip'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
      if ('name' in changes) onClose();
    } catch (err) {
      setError(err);
    }
  };

  const handleSaveProfile = async () => {
    if (!displayName.trim()) return;
    setSavingProfile(true);
    await update({ name: displayName.trim(), gender });
    setSavingProfile(false);
  };

  return (
    <>
      <Sheet open={!cropSrc} onClose={onClose} title={t('account.editProfile')}>
        <div className="fsl-account-menu__avatar-row flex items-center gap-3 mb-4">
          <Avatar name={u.name} avatarUrl={u.avatarUrl} size="xl" />
          <div className="fsl-account-menu__photo-actions flex flex-col gap-1">
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handlePhotoFileChange}
            />
            <button
              type="button"
              className="fsl-account-menu__photo-btn inline-flex items-center gap-1 bg-transparent p-0 min-h-11 text-base font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="camera" size={16} />
              <span>{t('account.changePhoto')}</span>
            </button>
            {u.avatarUrl && (
              <button
                type="button"
                className="fsl-account-menu__photo-btn fsl-account-menu__photo-btn--remove inline-flex items-center gap-1 bg-transparent p-0 min-h-11 text-base font-medium text-danger hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
                onClick={() => update({ avatarUrl: null })}
              >
                {t('account.removePhoto')}
              </button>
            )}
          </div>
        </div>

        <div className="fsl-account-menu__profile-form flex flex-col gap-4">
          <div className="fsl-form-group flex flex-col gap-1.5">
            <Label htmlFor="fsl-account-name-input" className="fsl-form-label text-foreground">
              {t('account.displayName')}
            </Label>
            <Input
              id="fsl-account-name-input"
              type="text"
              className="fsl-input"
              aria-label={t('account.displayName')}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>

          <div className="fsl-account-menu__gender-group flex flex-col gap-1.5">
            <span className="fsl-form-label text-sm font-medium text-foreground">{t('account.gender')}</span>

            <ChoiceGroup
              className="fsl-account-menu__gender-toggle grid grid-cols-2 gap-2"
              aria-label={t('account.gender')}
              value={gender ?? ''}
              onValueChange={(value) => setGender(value as Gender)}
            >
              {(['M', 'F'] as const).map((value) => (
                <ChoiceItem
                  key={value}
                  value={value}
                  onClick={() => {
                    if (gender === value) setGender(null);
                  }}
                  className="fsl-account-menu__gender-btn flex items-center justify-center gap-2 rounded-xl border text-muted-foreground data-checked:font-semibold data-checked:text-foreground data-checked:border-primary data-checked:inset-ring data-checked:inset-ring-primary"
                >
                  <Icon name={value === 'M' ? 'mars' : 'venus'} />
                  {t(value === 'M' ? 'people.genderMale' : 'people.genderFemale')}
                </ChoiceItem>
              ))}
            </ChoiceGroup>
          </div>
          {error !== null && <InlineError error={error} />}
          <Button
            variant="primary"
            block
            loading={savingProfile}
            disabled={!displayName.trim() || savingProfile}
            onClick={handleSaveProfile}
            className="fsl-account-menu__save-profile mt-1"
          >
            {t('personalEntry.save')}
          </Button>
        </div>
      </Sheet>
      {cropSrc && (
        <AvatarCropModal
          open
          imageSrc={cropSrc}
          onCancel={() => setCropSrc(null)}
          onSave={async (avatarUrl) => {
            setCropSrc(null);
            await update({ avatarUrl });
          }}
        />
      )}
    </>
  );
}
