"use client";

import { useState } from "react";
import { SettingRow } from "@/components/settings/setting-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { ActionButton, ActionButtonGroup } from "@/components/shared/action-button";
import UiSwitch from "@/components/shared/ui-switch";
import { ShoppingCartIcon } from "@heroicons/react/24/outline";
import { Button, Input, Label, ListBox, Select, TextField } from "@heroui/react";
import { useTranslations } from "next-intl";

import type { BringListDto } from "@norish/shared/contracts/dto/bring-config";
import { useBringConfigQuery, useBringMutations } from "@norish/shared-react/groceries";

export default function BringCard() {
  const t = useTranslations("settings.user.bring");
  const { data: config } = useBringConfigQuery();
  const { testConnection, isTesting, saveConfig, isSaving, deleteConfig, isDeleting } =
    useBringMutations();

  const [emailDraft, setEmailDraft] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [lists, setLists] = useState<BringListDto[]>([]);
  const [selectedListUuidDraft, setSelectedListUuidDraft] = useState<string | null | undefined>(
    undefined
  );
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);

  const email = emailDraft ?? config?.email ?? "";
  const selectedListUuid =
    selectedListUuidDraft !== undefined ? selectedListUuidDraft : (config?.listUuid ?? null);
  const enabled = enabledDraft ?? config?.enabled ?? false;

  const availableLists: BringListDto[] =
    lists.length > 0
      ? lists
      : config?.listUuid
        ? [{ listUuid: config.listUuid, name: config.listName ?? config.listUuid }]
        : [];

  const selectedListName =
    availableLists.find((list) => list.listUuid === selectedListUuid)?.name ??
    (selectedListUuid && selectedListUuid === config?.listUuid ? config.listName : null);

  const isBusy = isSaving || isDeleting;
  const canTest = !isBusy && email.trim().length > 0 && (password.length > 0 || Boolean(config));
  const canSave = canTest && (!enabled || Boolean(selectedListUuid));

  const handleTest = async () => {
    if (!canTest) return;

    const loadedLists = await testConnection({
      email: email.trim(),
      password: password.length > 0 ? password : undefined,
    });

    if (!loadedLists) return;

    setLists(loadedLists);
    if (!loadedLists.some((list) => list.listUuid === selectedListUuid)) {
      setSelectedListUuidDraft(loadedLists[0]?.listUuid ?? null);
    }
    if (enabledDraft === null && !config && loadedLists.length > 0) {
      setEnabledDraft(true);
    }
  };

  const handleSave = async () => {
    if (!canSave) return;

    const ok = await saveConfig({
      version: config?.version,
      email: email.trim(),
      password: password.length > 0 ? password : undefined,
      listUuid: selectedListUuid,
      listName: selectedListName,
      enabled,
    });

    if (!ok) return;

    setPassword("");
    setEmailDraft(null);
    setSelectedListUuidDraft(undefined);
    setEnabledDraft(null);
  };

  const handleDisconnect = async () => {
    const ok = await deleteConfig(config?.version);

    if (!ok) return;

    setEmailDraft(null);
    setPassword("");
    setLists([]);
    setSelectedListUuidDraft(undefined);
    setEnabledDraft(null);
  };

  return (
    <SettingsCard description={t("description")} icon={ShoppingCartIcon} title={t("title")}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-2">
          <TextField
            className="min-w-0"
            isDisabled={isBusy}
            type="email"
            value={email}
            onChange={setEmailDraft}
          >
            <Label>{t("email")}</Label>
            <Input placeholder={t("emailPlaceholder")} variant="secondary" />
          </TextField>

          <TextField
            className="min-w-0"
            isDisabled={isBusy}
            type="password"
            value={password}
            onChange={setPassword}
          >
            <Label>{t("password")}</Label>
            <Input
              placeholder={config ? t("passwordKeepPlaceholder") : t("passwordPlaceholder")}
              variant="secondary"
            />
          </TextField>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <Button isDisabled={!canTest || isTesting} variant="secondary" onPress={handleTest}>
            {isTesting ? t("connecting") : t("connectAndLoadLists")}
          </Button>

          {availableLists.length > 0 && (
            <Select
              aria-label={t("list")}
              className="min-w-56 flex-1"
              isDisabled={isBusy}
              placeholder={t("listPlaceholder")}
              value={selectedListUuid}
              variant="secondary"
              onChange={(selected) => {
                if (typeof selected === "string") {
                  setSelectedListUuidDraft(selected);
                }
              }}
            >
              <Label>{t("list")}</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {availableLists.map((list) => (
                    <ListBox.Item key={list.listUuid} id={list.listUuid} textValue={list.name}>
                      {list.name}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          )}
        </div>

        <SettingRow description={t("enabledDescription")} title={t("enabled")}>
          <UiSwitch
            aria-label={t("enabled")}
            isDisabled={isBusy}
            isSelected={enabled}
            onValueChange={setEnabledDraft}
          />
        </SettingRow>

        <ActionButtonGroup>
          <ActionButton
            action="save"
            isDisabled={!canSave || isSaving}
            isPending={isSaving}
            onPress={handleSave}
          >
            {t("save")}
          </ActionButton>
          {config && (
            <ActionButton
              action="delete"
              isDisabled={isDeleting}
              isPending={isDeleting}
              onPress={handleDisconnect}
            >
              {t("disconnect")}
            </ActionButton>
          )}
        </ActionButtonGroup>
      </div>
    </SettingsCard>
  );
}
