/**
 * Signal Bot — new (create) page. Route: `/signal/new`.
 * After saving, opens the bot page so the alert message can be copied.
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';

import MainLayout from '@/components/layout/MainLayout';
import { SignalBotForm } from '@/features/bots/bot-types/signal/form/SignalBotForm';
import {
  createDefaultSignalForm,
  toCreateSignalBotInput,
  type SignalFormState,
} from '@/features/bots/bot-types/signal/form/signalFormModel';
import { useCreateSignalBot } from '@/hooks/useSignalBots';
import { toast } from '@/lib/toast';
import { useUIStore } from '@/stores/uiStore';
import { SignalAccessGuard } from './SignalAccessGuard';

const SignalBotNewBody: React.FC = () => {
  const navigate = useNavigate();
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);
  const create = useCreateSignalBot();
  const initial = React.useMemo(() => createDefaultSignalForm(), []);

  const handleSubmit = (form: SignalFormState, futures: boolean) => {
    create.mutate(toCreateSignalBotInput(form, futures, !isLiveTrading), {
      onSuccess: (data) => {
        toast.success('Signal Bot created');
        navigate(data?.botId ? `/signal/${data.botId}` : '/signal');
      },
    });
  };

  return (
    <div className="mx-auto w-full max-w-4xl p-sm sm:p-md">
      <SignalBotForm
        mode="create"
        initial={initial}
        saving={create.isPending}
        submitError={create.error?.message ?? null}
        onSubmit={handleSubmit}
        onCancel={() => navigate('/signal')}
      />
    </div>
  );
};

const SignalBotNew: React.FC = () => (
  <SignalAccessGuard>
    <MainLayout
      pageTitle="Signal Bot — New"
      activePage="/signal/new"
      fullyScrollable
      navigationBack
    >
      <SignalBotNewBody />
    </MainLayout>
  </SignalAccessGuard>
);

export default SignalBotNew;
