import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import Tool from "@/models/Tool";

export const dynamic = "force-dynamic";

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const authHeader = req.headers.get("authorization");
    const expectedKey = process.env.TOOL_UPDATE_API_KEY;

    if (!expectedKey) {
      console.error("TOOL_UPDATE_API_KEY is not set in environment variables");
      return NextResponse.json({ error: "Server misconfiguration" }, { status: 500 });
    }

    if (!authHeader || authHeader !== `Bearer ${expectedKey}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = await props.params;
    const toolId = params.id;
    let body;

    try {
      body = await req.json();
    } catch (e) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const { loginData } = body;

    if (!loginData) {
      return NextResponse.json({ error: "Missing loginData in request body" }, { status: 400 });
    }

    await dbConnect();

    const tool = await Tool.findById(toolId);
    if (!tool) {
      return NextResponse.json({ error: "Tool not found" }, { status: 404 });
    }

    tool.loginData = loginData;
    await tool.save();

    return NextResponse.json({ success: true, message: "Tool cookies updated successfully" });
  } catch (error: any) {
    console.error("Error updating tool cookies:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
