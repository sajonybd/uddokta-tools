import mongoose from "mongoose";
import Setting from "@/models/Setting";
import Tool from "@/models/Tool";
import ChatGptProject from "@/models/ChatGptProject";
import {
  extractProxySourceFromSetting,
  extractProxySourceFromTool,
  getEffectiveProxyCandidatesFromSource,
} from "@/lib/proxy-pool";

export const DEFAULT_EXTENSION_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";

export const DEFAULT_MIN_EXTENSION_VERSION = "2.1.0";
export const OFFICIAL_EXTENSION_ID = "naolbfdgjgfehcjeojagkoipnbokgjni";

export type ExtensionAccessMode = "both" | "official_for_users" | "official_only";

export function resolveExtensionAccessMode(setting: any): ExtensionAccessMode {
  if (
    setting?.extensionAccessMode === "both" ||
    setting?.extensionAccessMode === "official_for_users" ||
    setting?.extensionAccessMode === "official_only"
  ) {
    return setting.extensionAccessMode;
  }
  return setting?.requireOfficialExtension ? "official_only" : "both";
}

export function shouldEnforceOfficialForUser(mode: ExtensionAccessMode, isAdmin: boolean): boolean {
  if (mode === "official_only") return true;
  if (mode === "official_for_users") return !isAdmin;
  return false;
}

export function compareSemver(a?: string | null, b?: string | null): number {
  if (!a || typeof a !== "string") return -1;
  if (!b || typeof b !== "string") return 1;
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split(".")
      .map((n) => {
        const num = parseInt(n, 10);
        return Number.isFinite(num) ? num : NaN;
      });

  const pa = parse(a);
  const pb = parse(b);
  if (pa.length === 0 || pa.some(Number.isNaN)) return -1;
  if (pb.length === 0 || pb.some(Number.isNaN)) return 1;

  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export async function getMinExtensionVersion(): Promise<string> {
  const setting = (await Setting.findOne({}).select("minExtensionVersion").lean()) as any;
  const v = typeof setting?.minExtensionVersion === "string" ? setting.minExtensionVersion.trim() : "";
  return v || DEFAULT_MIN_EXTENSION_VERSION;
}

export function buildUserProjectName(userId: string, customId?: number | null): string {
  if (customId && Number.isFinite(customId)) {
    return `UBD-${customId}`;
  }
  return `UBD-${String(userId).slice(-6).toUpperCase()}`;
}

export async function getExtensionConfigForUser({
  userId,
  customId,
  includeProxy = true,
  accountKey,
  isAdmin = false,
  toolId = null,
}: {
  userId: string;
  customId?: number | null;
  includeProxy?: boolean;
  accountKey?: string;
  isAdmin?: boolean;
  toolId?: string | null;
}) {
  const validToolId =
    toolId && typeof toolId === "string" && mongoose.Types.ObjectId.isValid(toolId)
      ? toolId
      : null;

  const [setting, userProjects, toolDoc] = await Promise.all([
    Setting.findOne({}).lean(),
    ChatGptProject.find({ userId }).sort({ updatedAt: -1 }).lean(),
    validToolId
      ? Tool.findById(validToolId)
          .select(
            "name extensionUserAgent useCustomProxy proxyEnabled proxyScheme proxyHost proxyPort proxyUsername proxyPassword proxyPool proxyCooldownHours"
          )
          .lean()
      : Promise.resolve(null),
  ]);

  const s = setting as any;
  const t = toolDoc as any;
  const desiredProjectName = buildUserProjectName(userId, customId);

  const chatgptProjects: Record<
    string,
    {
      accountKey: string;
      projectId: string;
      projectUrl: string;
      projectName: string;
      projectIds: string[];
      chatIds: string[];
    }
  > = {};

  for (const p of userProjects as any[]) {
    if (!p?.accountKey || !p?.projectId) continue;
    const mergedProjectIds: string[] = Array.from(
      new Set([p.projectId, ...(Array.isArray(p.projectIds) ? p.projectIds : [])].filter((v: unknown): v is string => typeof v === "string" && v.length > 0))
    );
    const mergedChatIds: string[] = Array.from(
      new Set((Array.isArray(p.chatIds) ? p.chatIds : []).filter((v: unknown): v is string => typeof v === "string" && v.length > 0))
    );
    chatgptProjects[p.accountKey] = {
      accountKey: p.accountKey,
      projectId: p.projectId,
      projectUrl: p.projectUrl,
      projectName: p.projectName || desiredProjectName,
      projectIds: mergedProjectIds,
      chatIds: mergedChatIds,
    };
  }

  const preferredProj = accountKey
    ? chatgptProjects[accountKey] || null
    : (userProjects[0] as any) || null;

  const globalSource = extractProxySourceFromSetting(s);
  const usingToolProxy = Boolean(t?.useCustomProxy);
  const effectiveSource = usingToolProxy
    ? extractProxySourceFromTool(t, globalSource.cooldownHours)
    : globalSource;

  const proxyCandidates = getEffectiveProxyCandidatesFromSource(effectiveSource);
  const activeProxy = proxyCandidates[0] || null;
  const proxyEnabled = Boolean(effectiveSource.enabled && activeProxy);
  const proxyMisconfigured = Boolean(usingToolProxy && effectiveSource.enabled && !activeProxy);

  const extensionAccessMode = resolveExtensionAccessMode(s);
  const enforceOfficial = shouldEnforceOfficialForUser(extensionAccessMode, Boolean(isAdmin));

  const effectiveUserAgent =
    (typeof t?.extensionUserAgent === "string" && t.extensionUserAgent.trim().length > 0
      ? t.extensionUserAgent.trim()
      : "") ||
    (typeof s?.extensionUserAgent === "string" && s.extensionUserAgent.trim().length > 0
      ? s.extensionUserAgent.trim()
      : DEFAULT_EXTENSION_UA);

  return {
    isAdmin: Boolean(isAdmin),
    activeToolId: t ? String(t._id) : null,
    minExtensionVersion:
      typeof s?.minExtensionVersion === "string" && s.minExtensionVersion.trim().length > 0
        ? s.minExtensionVersion.trim()
        : DEFAULT_MIN_EXTENSION_VERSION,
    extensionAccessMode,
    requireOfficialExtension: enforceOfficial,
    userAgent: effectiveUserAgent,
    projectIsolationEnabled: s?.chatgptProjectIsolationEnabled ?? true,
    proxy: includeProxy
      ? {
          enabled: proxyEnabled,
          misconfigured: proxyMisconfigured,
          scope: usingToolProxy ? "tool" : "global",
          toolId: t ? String(t._id) : null,
          scheme: activeProxy?.scheme === "https" ? "https" : "http",
          host: activeProxy?.host || "",
          port: activeProxy?.port || 0,
          username: activeProxy?.username || "",
          password: activeProxy?.password || "",
          pool: proxyEnabled
            ? proxyCandidates.map((p) => ({
                id: p.id,
                scheme: p.scheme,
                host: p.host,
                port: p.port,
                username: p.username,
                password: p.password,
              }))
            : [],
        }
      : null,
    chatgptProject: {
      accountKey: preferredProj?.accountKey || accountKey || "default",
      projectId: preferredProj?.projectId || null,
      projectUrl: preferredProj?.projectUrl || null,
      projectName: preferredProj?.projectName || desiredProjectName,
      projectIds: preferredProj?.projectIds || [],
      chatIds: preferredProj?.chatIds || [],
    },
    chatgptProjects,
  };
}
