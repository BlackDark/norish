import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { BringItemInputDto } from "@norish/shared/contracts/dto/bring-config";

import { toastFailure, usePlatform } from "../platform";
import { useTRPC } from "../trpc";

export function useBringConfigQuery() {
  const trpc = useTRPC();

  return useQuery({
    ...trpc.bring.getConfig.queryOptions(),
    staleTime: 60_000,
  });
}

export function useBringMutations() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = usePlatform();

  const invalidateConfig = () =>
    queryClient.invalidateQueries({ queryKey: trpc.bring.getConfig.queryKey() });

  const testConnectionMutation = useMutation({
    ...trpc.bring.testConnection.mutationOptions(),
    onError: (error) => {
      toastFailure(toast, error, () =>
        toast.show({
          severity: "danger",
          title: toast.translate("settings.user.bring.testFailed"),
        })
      );
    },
  });

  const saveConfigMutation = useMutation({
    ...trpc.bring.saveConfig.mutationOptions(),
    onSuccess: async () => {
      await invalidateConfig();
      toast.show({
        severity: "success",
        title: toast.translate("settings.user.bring.saved"),
      });
    },
    onError: (error) => {
      toastFailure(toast, error, () =>
        toast.show({
          severity: "danger",
          title: toast.translate("settings.user.bring.saveFailed"),
        })
      );
    },
  });

  const deleteConfigMutation = useMutation({
    ...trpc.bring.deleteConfig.mutationOptions(),
    onSuccess: async () => {
      await invalidateConfig();
      toast.show({
        severity: "success",
        title: toast.translate("settings.user.bring.disconnected"),
      });
    },
    onError: (error) => {
      toastFailure(toast, error, () =>
        toast.show({
          severity: "danger",
          title: toast.translate("settings.user.bring.disconnectFailed"),
        })
      );
    },
  });

  const addItemsMutation = useMutation({
    ...trpc.bring.addItems.mutationOptions(),
    onSuccess: (result) => {
      toast.show({
        severity: "success",
        title: toast.translate("groceries.panel.bringAdded", {
          count: result.count,
          list: result.listName ?? "Bring!",
        }),
      });
    },
    onError: (error) => {
      toastFailure(toast, error, () =>
        toast.show({
          severity: "warning",
          title: toast.translate("groceries.panel.bringFailed"),
        })
      );
    },
  });

  return {
    testConnection: (input: { email: string; password?: string }) =>
      testConnectionMutation
        .mutateAsync(input)
        .then((result) => result.lists)
        .catch(() => null),
    isTesting: testConnectionMutation.isPending,
    saveConfig: (input: {
      version?: number;
      email: string;
      password?: string;
      listUuid: string | null;
      listName: string | null;
      enabled: boolean;
    }) =>
      saveConfigMutation
        .mutateAsync(input)
        .then(() => true)
        .catch(() => false),
    isSaving: saveConfigMutation.isPending,
    deleteConfig: (version?: number) =>
      deleteConfigMutation
        .mutateAsync({ version })
        .then(() => true)
        .catch(() => false),
    isDeleting: deleteConfigMutation.isPending,
    addBringItems: (items: BringItemInputDto[]) =>
      addItemsMutation
        .mutateAsync({ items })
        .then(() => true)
        .catch(() => false),
    isAddingToBring: addItemsMutation.isPending,
  };
}
