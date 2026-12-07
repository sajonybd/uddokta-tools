import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import UserDevice from "@/models/UserDevice";
import DeviceSession from "@/models/DeviceSession";
import ChatGptProject from "@/models/ChatGptProject";
import { buildUserProjectName, compareSemver, getMinExtensionVersion } from "@/lib/extension-config";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      uid,
      deviceId,
      version,
      projectId,
      projectUrl,
      projectName,
      chatId,
      accountKey = "default",
      clear = false,
      addOnly = false,
    } = body;

    if (!uid || !deviceId) {
      return NextResponse.json({ error: "Missing identifiers" }, { status: 400 });
    }

    await dbConnect();

    const minExtensionVersion = await getMinExtensionVersion();
    if (!version || compareSemver(version, minExtensionVersion) < 0) {
      return NextResponse.json({ error: "Outdated extension version" }, { status: 426 });
    }

    const [user, device, activeSession] = await Promise.all([
      User.findById(uid).select("role status isLocked lockedUntil customId"),
      UserDevice.findOne({ deviceId, userId: uid, status: "ACTIVE" }),
      DeviceSession.findOne({ userId: uid, status: "active" }),
    ]);

    if (!user || !device || !activeSession) {
      return NextResponse.json({ error: "Unauthorized device or session" }, { status: 401 });
    }

    if (user.status === "blocked" || (user.isLocked && user.lockedUntil && user.lockedUntil > new Date())) {
      return NextResponse.json({ error: "Account locked or blocked" }, { status: 403 });
    }

    const normalizedAccountKey = typeof accountKey === "string" && accountKey.trim() ? accountKey.trim() : "default";

    if (clear) {
      await ChatGptProject.deleteOne({ userId: uid, accountKey: normalizedAccountKey });
      return NextResponse.json({ ok: true, cleared: true });
    }

    // Track an individual chat ID for this user on this account
    if (chatId && typeof chatId === "string" && /^[a-zA-Z0-9_-]{6,120}$/.test(chatId.trim())) {
      const existing = await ChatGptProject.findOneAndUpdate(
        { userId: uid, accountKey: normalizedAccountKey },
        {
          $addToSet: { chatIds: chatId.trim() },
          $set: { updatedAt: new Date() },
        },
        { returnDocument: "after" }
      );
      if (existing) {
        return NextResponse.json({
          ok: true,
          chatgptProject: {
            accountKey: existing.accountKey,
            projectId: existing.projectId,
            projectUrl: existing.projectUrl,
            projectName: existing.projectName,
            projectIds: existing.projectIds || [existing.projectId],
            chatIds: existing.chatIds || [],
          },
        });
      }
    }

    if (typeof projectId !== "string" || !/^[a-zA-Z0-9_-]{4,160}$/.test(projectId.trim())) {
      return NextResponse.json({ error: "Invalid projectId" }, { status: 400 });
    }

    if (typeof projectUrl !== "string" || !projectUrl.startsWith("https://chatgpt.com/g/")) {
      return NextResponse.json({ error: "Invalid projectUrl" }, { status: 400 });
    }

    const cleanProjectId = projectId.trim();
    const cleanProjectUrl = projectUrl.trim();
    const cleanProjectName =
      typeof projectName === "string" && projectName.trim()
        ? projectName.trim().slice(0, 80)
        : buildUserProjectName(String(user._id), user.customId);

    if (addOnly) {
      const existing = await ChatGptProject.findOne({ userId: uid, accountKey: normalizedAccountKey });
      if (existing) {
        const updated = await ChatGptProject.findOneAndUpdate(
          { userId: uid, accountKey: normalizedAccountKey },
          {
            $addToSet: { projectIds: cleanProjectId },
            $set: { updatedAt: new Date() },
          },
          { returnDocument: "after" }
        );
        return NextResponse.json({
          ok: true,
          chatgptProject: {
            accountKey: updated.accountKey,
            projectId: updated.projectId,
            projectUrl: updated.projectUrl,
            projectName: updated.projectName,
            projectIds: Array.from(new Set([updated.projectId, ...(updated.projectIds || [])])),
            chatIds: updated.chatIds || [],
          },
        });
      }
    }

    const saved = await ChatGptProject.findOneAndUpdate(
      { userId: uid, accountKey: normalizedAccountKey },
      {
        $set: {
          projectId: cleanProjectId,
          projectUrl: cleanProjectUrl,
          projectName: cleanProjectName,
          updatedAt: new Date(),
        },
        $addToSet: {
          projectIds: cleanProjectId,
        },
        $setOnInsert: {
          userId: uid,
          accountKey: normalizedAccountKey,
          chatIds: [],
          createdAt: new Date(),
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    return NextResponse.json({
      ok: true,
      chatgptProject: {
        accountKey: saved.accountKey,
        projectId: saved.projectId,
        projectUrl: saved.projectUrl,
        projectName: saved.projectName,
        projectIds: Array.from(new Set([saved.projectId, ...(saved.projectIds || [])])),
        chatIds: saved.chatIds || [],
      },
    });
  } catch (error) {
    console.error("Extension chatgpt-project API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
