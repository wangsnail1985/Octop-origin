/**
 * useStorageBackends — admin storage backend management hook + type definitions.
 */
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { getStorageLogo } from "../../../assets/storage";
import { request } from "../../../api/request";

function storageBrandIcon(kind: string): ReactNode {
  const src = getStorageLogo(kind);
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      width={36}
      height={36}
      draggable={false}
      style={{ width: 36, height: 36, borderRadius: 8, objectFit: "cover" }}
    />
  );
}

export interface StorageBackendRow {
  id: number;
  name: string;
  kind: string;
  endpoint: string | null;
  /** Masked on the server — first 4 chars + asterisks. */
  access_key: string | null;
  bucket: string | null;
  region: string | null;
  config_json: string | null;
  note: string | null;
  enabled: boolean;
  /** Admin storage browse only (``/admin/backend``); expert workspace is always available. */
  previewable?: boolean;
  visibility?: "all" | "groups" | "owner" | "department";
  group_ids?: string[];
  created_at: number;
  updated_at: number;
}

/** Field descriptor for a single form field in a StorageTypeDef */
export interface StorageFieldDef {
  key: string;
  /** i18n key for the label, e.g. "storage.accessKeyLabel" */
  labelKey: string;
  /** i18n key for required-field validation (defaults by ``key`` when omitted). */
  requiredMessageKey?: string;
  required?: boolean;
  secret?: boolean;
  placeholder?: string;
  type?: "text" | "password" | "number" | "textarea" | "switch";
}

/** Kinds that map to a harness backend spec. */
export const AGENT_RESOLVABLE_STORAGE_KINDS = new Set([
  "cos",
  "s3",
  "oss",
  "obs",
  "tos",
  "custom",
  "filesystem",
  "shell",
  "postgres",
  "docker",
  "opensandbox",
]);

export function isAgentResolvableStorageKind(kind: string): boolean {
  return AGENT_RESOLVABLE_STORAGE_KINDS.has(kind.toLowerCase());
}

/** Definition of a preset storage backend type shown in the supported-types tab. */
export interface StorageTypeDef {
  kind: string;
  /** i18n key for the display name */
  nameKey: string;
  /** i18n key for the description */
  descKey: string;
  /** accent color for the card */
  color: string;
  /** Brand / figurative icon node */
  icon: ReactNode;
  /** ordered list of form fields relevant to this type */
  fields: StorageFieldDef[];
}

export const STORAGE_TYPE_DEFS: StorageTypeDef[] = [
  {
    kind: "filesystem",
    nameKey: "storage.kindFilesystem",
    descKey: "storage.descFilesystem",
    color: "#52c41a",
    icon: storageBrandIcon("filesystem"),
    fields: [
      {
        key: "bucket",
        labelKey: "storage.rootDirLabel",
        requiredMessageKey: "storage.pleaseEnterRootDir",
        required: true,
        placeholder: "/data/agent-workspace",
      },
    ],
  },
  {
    kind: "shell",
    nameKey: "storage.kindShell",
    descKey: "storage.descShell",
    color: "#722ed1",
    icon: storageBrandIcon("shell"),
    fields: [
      {
        key: "bucket",
        labelKey: "storage.rootDirLabel",
        requiredMessageKey: "storage.pleaseEnterRootDir",
        required: true,
        placeholder: "/workspace",
      },
      { key: "region", labelKey: "storage.timeoutLabel", placeholder: "120" },
    ],
  },
  {
    kind: "postgres",
    nameKey: "storage.kindPostgres",
    descKey: "storage.descPostgres",
    color: "#336791",
    icon: storageBrandIcon("postgres"),
    fields: [
      {
        key: "endpoint",
        labelKey: "storage.hostLabel",
        requiredMessageKey: "storage.pleaseEnterHost",
        required: true,
        placeholder: "localhost:5432",
      },
      {
        key: "access_key",
        labelKey: "storage.dbUserLabel",
        requiredMessageKey: "storage.pleaseEnterDbUser",
        required: true,
        placeholder: "postgres",
      },
      {
        key: "secret_key",
        labelKey: "storage.dbPasswordLabel",
        requiredMessageKey: "storage.pleaseEnterDbPassword",
        required: true,
        secret: true,
        placeholder: "••••••••",
      },
      {
        key: "bucket",
        labelKey: "storage.dbNameLabel",
        requiredMessageKey: "storage.pleaseEnterDbName",
        required: true,
        placeholder: "mydb",
      },
      {
        key: "region",
        labelKey: "storage.dbSchemaLabel",
        placeholder: "public",
      },
    ],
  },
  {
    kind: "custom",
    nameKey: "storage.kindCustom",
    descKey: "storage.descCustom",
    color: "#7aa116",
    icon: storageBrandIcon("custom"),
    fields: [
      {
        key: "endpoint",
        labelKey: "storage.endpointLabel",
        placeholder: "https://...",
      },
      {
        key: "access_key",
        labelKey: "storage.accessKeyLabel",
        placeholder: "AKxxx",
      },
      {
        key: "secret_key",
        labelKey: "storage.secretKeyLabel",
        secret: true,
        placeholder: "SKxxx",
      },
      {
        key: "bucket",
        labelKey: "storage.bucketLabel",
        placeholder: "my-bucket",
      },
      {
        key: "region",
        labelKey: "storage.regionLabel",
        placeholder: "us-east-1",
      },
    ],
  },
];

export const STORAGE_KINDS = STORAGE_TYPE_DEFS.map((t) => ({
  value: t.kind,
  labelKey: t.nameKey,
}));

export interface StorageTypeGroup {
  id: string;
  titleKey: string;
  kinds: readonly string[];
}

export const STORAGE_TYPE_GROUPS: StorageTypeGroup[] = [
  {
    id: "local",
    titleKey: "storage.groupLocal",
    kinds: ["filesystem", "shell"],
  },
  {
    id: "object",
    titleKey: "storage.groupObject",
    kinds: ["custom"],
  },
  {
    id: "database",
    titleKey: "storage.groupDatabase",
    kinds: ["postgres"],
  },
];

/** Group a backend kind belongs to (local / object / sandbox / database). */
export function storageKindGroup(kind: string): StorageTypeGroup | undefined {
  const normalized = kind.toLowerCase();
  return STORAGE_TYPE_GROUPS.find((g) => g.kinds.includes(normalized));
}

export interface UseStorageBackendsResult {
  backends: StorageBackendRow[];
  loading: boolean;
  error: string | null;
  fetchAll: () => Promise<void>;
}

export function useStorageBackends(): UseStorageBackendsResult {
  const [backends, setBackends] = useState<StorageBackendRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await request<StorageBackendRow[]>(
        "/admin/storage-backends",
      );
      setBackends(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载存储后端失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  return { backends, loading, error, fetchAll };
}
