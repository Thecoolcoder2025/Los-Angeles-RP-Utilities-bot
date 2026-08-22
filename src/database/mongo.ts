import { MongoClient, type Db } from "mongodb";
import { env } from "../config/env.js";
import { logger } from "../logger.js";

class MongoService {
  private client: MongoClient | null = null;
  private database: Db | null = null;

  async connect(): Promise<void> {
    if (this.client && this.database) {
      return;
    }

    logger.info("Connecting to MongoDB Atlas", { database: env.mongodbDatabase });

    const client = new MongoClient(env.mongodbUri, {
      appName: "los-angeles-rp-utilities-bot",
      serverSelectionTimeoutMS: 10_000
    });

    await client.connect();
    await client.db("admin").command({ ping: 1 });

    this.client = client;
    this.database = client.db(env.mongodbDatabase);

    logger.info("MongoDB connection established", { database: env.mongodbDatabase });
  }

  db(): Db {
    if (!this.database) {
      throw new Error("MongoDB is not connected.");
    }

    return this.database;
  }

  async ping(): Promise<void> {
    if (!this.client) {
      await this.connect();
      return;
    }

    await this.client.db("admin").command({ ping: 1 });
  }

  async close(): Promise<void> {
    if (!this.client) {
      return;
    }

    await this.client.close();
    this.client = null;
    this.database = null;
    logger.info("MongoDB connection closed");
  }
}

export const mongo = new MongoService();
