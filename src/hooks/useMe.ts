import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from '@/src/api/me';
import type { MeResponse } from '@/src/api/me';
import { track } from '@/src/lib/telemetry';

const meKey = ['me'] as const;

export function useMe() {
  return useQuery({ queryKey: meKey, queryFn: api.fetchMe });
}

export function useUploadAvatar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.uploadAvatar,
    onSuccess: ({ avatarUrl }) => {
      track('avatar_changed');
      queryClient.setQueryData<MeResponse>(meKey, (prev) =>
        prev ? { ...prev, avatarUrl } : prev,
      );
    },
  });
}

export function useDeleteAvatar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.deleteAvatar,
    onSuccess: () => {
      track('avatar_changed');
      queryClient.setQueryData<MeResponse>(meKey, (prev) =>
        prev ? { ...prev, avatarUrl: null } : prev,
      );
    },
  });
}

export function useRegisterPushToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.registerPushToken,
    onSuccess: ({ pushNotificationsEnabled }) => {
      track('push_reminders_toggled', { enabled: pushNotificationsEnabled });
      queryClient.setQueryData<MeResponse>(meKey, (prev) =>
        prev ? { ...prev, pushNotificationsEnabled } : prev,
      );
    },
  });
}

export function useUnregisterPushToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.unregisterPushToken,
    onSuccess: () => {
      track('push_reminders_toggled', { enabled: false });
      queryClient.setQueryData<MeResponse>(meKey, (prev) =>
        prev ? { ...prev, pushNotificationsEnabled: false } : prev,
      );
    },
  });
}
