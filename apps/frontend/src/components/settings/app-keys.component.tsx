'use client';

import React, { FC, useCallback, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Input } from '@gitroom/react/form/input';
import { Button } from '@gitroom/react/form/button';

interface AppKeyField {
  key: string;
  label: string;
  secret: boolean;
  source: 'settings' | 'environment' | 'none';
  preview: string;
}

interface AppKeyGroup {
  platform: string;
  docs?: string;
  fields: AppKeyField[];
}

export const useCanManageAppKeys = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/app-settings/can-manage')).json();
  }, []);
  return useSWR<{ canManage: boolean }>('app-settings-can-manage', load, {
    revalidateOnFocus: false,
  });
};

const useAppKeys = () => {
  const fetch = useFetch();
  const load = useCallback(async () => {
    return (await fetch('/app-settings')).json();
  }, []);
  return useSWR<AppKeyGroup[]>('app-settings', load, {
    revalidateOnFocus: false,
  });
};

const sourceLabel = (field: AppKeyField) => {
  if (field.source === 'settings') {
    return `Saved here ${field.preview}`;
  }
  if (field.source === 'environment') {
    return `From hosting environment ${field.preview}`;
  }
  return 'Not set';
};

const AppKeyGroupBox: FC<{
  group: AppKeyGroup;
  onSaved: () => void;
}> = ({ group, onSaved }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const save = useCallback(
    async (override?: Record<string, string>) => {
      setSaving(true);
      try {
        const res = await fetch('/app-settings', {
          method: 'PUT',
          body: JSON.stringify({ values: override || values }),
        });
        if (!res.ok) {
          throw new Error();
        }
        setValues({});
        onSaved();
        toaster.show(t('settings_updated', 'Settings updated'), 'success');
      } catch {
        toaster.show(
          t('app_keys_save_failed', 'Could not save the keys'),
          'warning'
        );
      } finally {
        setSaving(false);
      }
    },
    [values, onSaved]
  );

  const clear = useCallback(() => {
    save(
      Object.fromEntries(
        group.fields
          .filter((f) => f.source === 'settings')
          .map((f) => [f.key, ''])
      )
    );
  }, [group, save]);

  const hasSaved = group.fields.some((f) => f.source === 'settings');
  const hasChanges = Object.values(values).some((v) => !!v.trim());

  return (
    <div className="bg-sixth border-fifth border rounded-[4px] p-[24px] flex flex-col gap-[12px]">
      <div className="flex items-center justify-between">
        <div className="text-[16px]">{group.platform}</div>
        {!!group.docs && (
          <a
            href={group.docs}
            target="_blank"
            rel="noreferrer"
            className="text-[12px] underline"
          >
            {t('how_to_get_keys', 'How to get these keys')}
          </a>
        )}
      </div>
      {group.fields.map((field) => (
        <div key={field.key} className="flex flex-col">
          <Input
            disableForm={true}
            removeError={true}
            label={field.label}
            name={field.key}
            type={field.secret ? 'password' : 'text'}
            autoComplete="off"
            placeholder={field.key}
            value={values[field.key] || ''}
            onChange={(e) =>
              setValues((v) => ({ ...v, [field.key]: e.target.value }))
            }
          />
          <div className="text-[12px] text-textColor opacity-70 mt-[4px]">
            {sourceLabel(field)}
          </div>
        </div>
      ))}
      <div className="flex gap-[12px] mt-[8px]">
        <Button
          type="button"
          loading={saving}
          disabled={!hasChanges}
          onClick={() => save()}
        >
          {t('save', 'Save')}
        </Button>
        {hasSaved && (
          <Button type="button" secondary={true} onClick={clear}>
            {t('remove_saved_keys', 'Remove saved keys')}
          </Button>
        )}
      </div>
    </div>
  );
};

export const AppKeysComponent = () => {
  const t = useT();
  const { data, isLoading, mutate } = useAppKeys();

  if (isLoading) {
    return <div className="animate-pulse">{t('loading', 'Loading...')}</div>;
  }

  return (
    <div className="flex flex-col gap-[16px]">
      <h3 className="text-[20px]">{t('app_keys', 'App Keys')}</h3>
      <div className="text-[14px] text-textColor opacity-70">
        {t(
          'app_keys_description',
          'Paste the developer keys of each social platform here instead of in your hosting environment variables. They are stored encrypted and take effect within a minute. Leave a field empty to keep its current value.'
        )}
      </div>
      {(data || []).map((group) => (
        <AppKeyGroupBox
          key={group.platform}
          group={group}
          onSaved={() => mutate()}
        />
      ))}
    </div>
  );
};
