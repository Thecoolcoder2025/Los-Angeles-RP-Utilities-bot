import { mongo } from "./mongo.js";

type CounterDocument = {
  _id: string;
  sequence: number;
};

export async function getNextSequence(name: string): Promise<number> {
  const result = await mongo.db().collection<CounterDocument>("counters").findOneAndUpdate(
    { _id: name },
    { $inc: { sequence: 1 } },
    {
      upsert: true,
      returnDocument: "after"
    }
  );

  if (!result) {
    throw new Error(`Could not generate sequence for ${name}`);
  }

  return result.sequence;
}
