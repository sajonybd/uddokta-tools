import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import ChatGptProject from "@/models/ChatGptProject";

export async function POST() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await dbConnect();
    const result = await ChatGptProject.deleteMany({});
    return NextResponse.json({
      ok: true,
      deletedCount: result.deletedCount || 0,
    });
  } catch (error) {
    console.error("Failed to reset ChatGPT projects:", error);
    return NextResponse.json({ error: "Failed to reset ChatGPT projects" }, { status: 500 });
  }
}
