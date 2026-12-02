/**
 * Signal Bot — edit page. Route: `/signal/edit/:id`.
 */
import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import MainLayout from '@/components/layout/MainLayout';
import EmptyState from '@/components/ui/empty-state';
import { SignalBotForm } from '@/features/bots/bot-types/signal/form/SignalBotForm';
import {
  formFromSignalBot,
  toChangeSignalBotInput,
  type SignalFormState,
} from '@/features/bots/bot-types/signal/form/signalFormModel';
import { useChangeSignalBot, useSignalBot } from '@/hooks/useSignalBots';
import { toast } from '@/lib/toast';
import { SignalAccessGuard } from './SignalAccessGuard';

const SignalBotEditBody: React.FC<{ id: string }> = ({ id }) => {
  const navigate = useNavigate();
  const { bot, isLoading, error } = useSignalBot(id);
  const change = useChangeSignalBot();
  const initial = React.useMemo(
    () => (bot ? formFromSignalBot(bot) : null),
    [bot]
  );

  if (!initial) {
    if (isLoading) return null;
    return (
      <EmptyState
        size="page"
        title="Signal Bot not found"
        {...(error ? { description: error } : {})}
        action={{ label: 'Back to Signal Bots', onClick: () => navigate('/signal') }}
      />
    );
  }

  const handleSubmit = (form: SignalFormState, futures: boolean) => {
    change.mutate(toChangeSignalBotInput(id, form, futures), {
      onSuccess: () => {
        toast.success('Signal Bot saved');
        navigate(`/signal/${id}`);
      },
    });
  };

  return (
    <div className="mx-auto w-full max-w-4xl p-sm sm:p-md">
      <SignalBotForm
        // Remount when the stored bot arrives so the form starts from it.
        key={bot?._id}
        mode="edit"
        initial={initial}
        saving={change.isPending}
        submitError={change.error?.message ?? null}
        onSubmit={handleSubmit}
        onCancel={() => navigate(`/signal/${id}`)}
      />
    </div>
  );
};

const SignalBotEdit: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  return (
    <SignalAccessGuard>
      <MainLayout
        pageTitle="Signal Bot — Edit"
        activePage="/signal"
        fullyScrollable
        navigationBack
      >
        <SignalBotEditBody id={id} />
      </MainLayout>
    </SignalAccessGuard>
  );
};

export default SignalBotEdit;
