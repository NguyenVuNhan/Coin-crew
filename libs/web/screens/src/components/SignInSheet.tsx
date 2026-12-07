import { useNavigate } from 'react-router';
import { useT } from '@cc/web-i18n';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SignInButtons } from './SignInButtons';

export interface SignInSheetProps {
  open: boolean;
  onClose(): void;
  returnTo: string;
}

export function SignInSheet({ open, onClose, returnTo }: SignInSheetProps) {
  const t = useT();
  const navigate = useNavigate();

  return (
    <Sheet open={open} onClose={onClose} title={t('who.signInTitle')}>
      <SignInButtons
        returnTo={returnTo}
        layout="stack"
        onDone={() => {
          onClose();
          navigate(returnTo);
        }}
      />
    </Sheet>
  );
}
