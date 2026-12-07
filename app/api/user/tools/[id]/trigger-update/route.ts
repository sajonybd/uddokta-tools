import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import Tool from "@/models/Tool";
import Package from "@/models/Package";
import Subscription from "@/models/Subscription";

export const dynamic = "force-dynamic";

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = await props.params;
    const toolId = params.id;
    const user = session.user as any;

    await dbConnect();

    const tool = await Tool.findById(toolId);
    if (!tool) {
      return NextResponse.json({ error: "Tool not found" }, { status: 404 });
    }

    // Verify user has access to this tool before letting them trigger an update
    let hasAccess = user.role === "admin";
    if (!hasAccess) {
      void Package.modelName;
      const subs = await Subscription.find({
        user: user.id || user._id,
        status: "active",
        endDate: { $gt: new Date() },
      }).populate({
        path: "packageId",
        strictPopulate: false,
        populate: {
          path: "tools",
          strictPopulate: false,
        },
      });

      hasAccess = subs.some((sub: any) => {
        if (!sub.packageId) return false;
        if (sub.itemType === "Tool") {
          return sub.packageId._id?.toString() === toolId || sub.packageId.toString() === toolId;
        }
        if (sub.itemType === "Package" && sub.packageId.tools) {
          return sub.packageId.tools.some((t: any) => t._id?.toString() === toolId || t.toString() === toolId);
        }
        return false;
      });
    }

    if (!hasAccess) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    if (!tool.thirdPartyUpdateUrl) {
      return NextResponse.json({ error: "No update URL configured for this tool" }, { status: 400 });
    }

    // Send the GET request to the third party
    const triggerResponse = await fetch(tool.thirdPartyUpdateUrl, {
      method: "GET",
      headers: {
        "Accept": "application/json"
      }
    });

    if (!triggerResponse.ok) {
        console.error("Failed to trigger 3rd party update", triggerResponse.status);
        return NextResponse.json({ error: "Failed to trigger update on the external server" }, { status: 500 });
    }

    const apiData = await triggerResponse.json();

    if (apiData.status !== "success" || !apiData.ct_session) {
       console.error("Invalid response from 3rd party update", apiData);
       return NextResponse.json({ error: "External server returned invalid data" }, { status: 500 });
    }

    let domain = "";
    if (apiData.final_url) {
      try {
        const urlObj = new URL(apiData.final_url);
        domain = `.${urlObj.hostname}`;
        tool.url = apiData.final_url;
      } catch (e) {
        console.error("Invalid final_url", apiData.final_url);
      }
    }

    const newCookie = {
      domain: domain || ".1clkaccess.store",
      expirationDate: Math.floor(Date.now() / 1000) + (365 * 24 * 60 * 60),
      hostOnly: false,
      httpOnly: true,
      name: "ct_session",
      path: "/",
      sameSite: "lax",
      secure: true,
      session: false,
      storeId: null,
      value: apiData.ct_session
    };

    tool.loginData = [newCookie];
    await tool.save();

    return NextResponse.json({ success: true, message: "Cookies updated successfully!" });
  } catch (error: any) {
    console.error("Error triggering tool update:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
