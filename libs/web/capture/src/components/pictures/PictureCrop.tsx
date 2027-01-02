import { useEffect, useState, type JSX } from 'react';
import { useT } from '../../copy';
import type { PictureImport } from '../../lib/pictureImport';

/** The amount as it stands in the picture, on the device that read it; elsewhere, where to check it. */
export function PictureCrop({ crop, refKey }: { crop: PictureImport['crop']; refKey: string }): JSX.Element {
  const t = useT();
  const [url, setUrl] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let current = true;
    setUrl(undefined);
    void crop(refKey).then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
  }, [crop, refKey]);

  if (url === null) return <p className="m-0 text-sm text-muted-foreground">{t('pictures.noCrop')}</p>;
  // The same height while it is being cut, so nothing below it moves.
  return (
    <div className="flex h-12 items-center">
      {/* The picture shows what the field beside it repeats as text. */}
      {url && <img src={url} alt="" className="max-h-12 max-w-full rounded-lg" />}
    </div>
  );
}
