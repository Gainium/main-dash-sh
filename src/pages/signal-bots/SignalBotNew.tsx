/**
 * Signal Bot — new (create) page. Route: `/signal/new`. The standard bot page
 * layout (chart, form, insights). After saving, opens the bot's drawer on its
 * Alert message tab so the message can be copied. Paper vs live comes from the
 * `paper-context` header the GraphQL client sends.
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';

import MainLayout from '@/components/layout/MainLayout';
import { SignalBotFormLayout } from '@/features/bots/bot-types/signal/form/SignalBotFormLayout';
import {
  createDefaultSignalForm,
  toCreateSignalBotInput,
  type SignalFormState,
} from '@/features/bots/bot-types/signal/form/signalFormModel';
import { useCreateSignalBot } from '@/hooks/useSignalBots';
import { toast } from '@/lib/toast';
import { signalBotViewRoute } from '@/utils/bots/navigation';
import { SignalAccessGuard } from './SignalAccessGuard';

const SignalBotNewBody: React.FC = () => {
  const navigate = useNavigate();
  const create = useCreateSignalBot();
  const initial = React.useMemo(() => createDefaultSignalForm(), []);

  const handleSubmit = (form: SignalFormState, futures: boolean) => {
    create.mutate(toCreateSignalBotInput(form, futures), {
      onSuccess: (data) => {
        toast.success('Signal Bot created');
        navigate(
          data?._id ? `${signalBotViewRoute(data._id)}?tab=webhook` : '/signal'
        );
      },
    });
  };

  return (
    <SignalBotFormLayout
      mode="create"
      initial={initial}
      saving={create.isPending}
      submitError={create.error?.message ?? null}
      onSubmit={handleSubmit}
    />
  );
};

const SignalBotNew: React.FC = () => (
  <SignalAccessGuard>
    <MainLayout
      pageTitle="Signal Bot - New"
      activePage="/signal/new"
      fullyScrollable
      navigationBack
    >
      <SignalBotNewBody />
    </MainLayout>
  </SignalAccessGuard>
);

export default SignalBotNew;
