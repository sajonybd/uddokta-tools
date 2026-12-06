import Setting from "@/models/Setting";
import ChatGptProject from "@/models/ChatGptProject";

export const DEFAULT_EXTENSION_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";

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
}: {
  userId: string;
  customId?: number | null;
  includeProxy?: boolean;
  accountKey?: string;
}) {
  const [setting, userProjects] = await Promise.all([
    Setting.findOne({}).lean(),
    ChatGptProject.find({ userId }).sort({ updatedAt: -1 }).lean(),
  ]);

  const s = setting as any;
  const desiredProjectName = buildUserProjectName(userId, customId);

  const chatgptProjects: Record<
    string,
    { accountKey: string; projectId: string; projectUrl: string; projectName: string }
  > = {};

  for (const p of userProjects as any[]) {
    if (!p?.accountKey || !p?.projectId) continue;
    chatgptProjects[p.accountKey] = {
      accountKey: p.accountKey,
      projectId: p.projectId,
      projectUrl: p.projectUrl,
      projectName: p.projectName || desiredProjectName,
    };
  }

  const preferredProj = accountKey
    ? chatgptProjects[accountKey] || null
    : (userProjects[0] as any) || null;

  const proxyHost = typeof s?.chatgptProxyHost === "string" ? s.chatgptProxyHost.trim() : "";
  const proxyPort = Number(s?.chatgptProxyPort || 0);
  const proxyEnabled = Boolean(s?.chatgptProxyEnabled && proxyHost && proxyPort > 0 && proxyPort <= 65535);

  return {
    userAgent:
      typeof s?.extensionUserAgent === "string" && s.extensionUserAgent.trim().length > 0
        ? s.extensionUserAgent.trim()
        : DEFAULT_EXTENSION_UA,
    projectIsolationEnabled: s?.chatgptProjectIsolationEnabled ?? true,
    proxy: includeProxy
      ? {
          enabled: proxyEnabled,
          scheme: s?.chatgptProxyScheme === "https" ? "https" : "http",
          host: proxyHost,
          port: proxyPort,
          username: typeof s?.chatgptProxyUsername === "string" ? s.chatgptProxyUsername : "",
          password: typeof s?.chatgptProxyPassword === "string" ? s.chatgptProxyPassword : "",
        }
      : null,
    chatgptProject: {
      accountKey: preferredProj?.accountKey || accountKey || "default",
      projectId: preferredProj?.projectId || null,
      projectUrl: preferredProj?.projectUrl || null,
      projectName: preferredProj?.projectName || desiredProjectName,
    },
    chatgptProjects,
  };
}
