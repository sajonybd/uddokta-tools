import mongoose, { Schema, Document } from "mongoose";

export interface IChatGptProject extends Document {
  userId: mongoose.Types.ObjectId;
  toolId?: mongoose.Types.ObjectId | null;
  accountKey: string;
  projectId: string;
  projectUrl: string;
  projectName: string;
  projectIds: string[];
  chatIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

const ChatGptProjectSchema = new Schema<IChatGptProject>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  toolId: { type: Schema.Types.ObjectId, ref: "Tool", default: null, index: true },
  accountKey: { type: String, required: true, default: "default", index: true },
  projectId: { type: String, required: true },
  projectUrl: { type: String, required: true },
  projectName: { type: String, required: true },
  projectIds: { type: [String], default: [] },
  chatIds: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

ChatGptProjectSchema.index({ userId: 1, accountKey: 1 }, { unique: true });

if (mongoose.models.ChatGptProject) {
  const schema = mongoose.models.ChatGptProject.schema;
  if (!schema.path("projectIds")) {
    schema.add({
      projectIds: { type: [String], default: [] },
      chatIds: { type: [String], default: [] },
    });
  }
}

export default mongoose.models.ChatGptProject ||
  mongoose.model<IChatGptProject>("ChatGptProject", ChatGptProjectSchema);
