const { randomUUID } = require("node:crypto");
const guid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const options = {
  min: ["SUB_PROCESSOR", "PROCTHROTTLEMIN", 100],
  max: ["SUB_PROCESSOR", "PROCTHROTTLEMAX", 100],
  boost: ["SUB_PROCESSOR", "be337238-0d82-4146-a960-4f3749d470c7", 6],
  display: ["SUB_VIDEO", "VIDEOIDLE", 86400],
  sleep: ["SUB_SLEEP", "STANDBYIDLE", 86400],
};
const settingIds = {
  min: "893dee8e-2bef-41e0-89c6-b55d0929964c",
  max: "bc5038f7-23e0-4960-96da-33abaf5935ec",
  display: "3c0bc021-c8a8-4e07-a973-6b14cbcb2b7e",
  sleep: "29f6c1db-86da-48c5-9fdb-f2b67b1f44da",
  boost: options.boost[1],
};
function plans(text) {
  return text.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/([\da-f-]{36})\s+\((.*)\)\s*(\*)?\s*$/i);
    if (!match || !guid.test(match[1].toLowerCase())) return [];
    return [{ id: match[1].toLowerCase(), name: match[2], active: !!match[3] }];
  });
}
function parseSettings(text) {
  // The two current indices are last in each block. Captions are localized.
  const result = {};
  for (const block of text.split(
    /(?=^.*?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})/gim,
  )) {
    for (const [key, [, alias]] of Object.entries(options)) {
      if (
        !block.toLowerCase().includes(settingIds[key]) &&
        !new RegExp("\\b" + alias + "\\b", "i").test(block)
      )
        continue;
      const nums = (block.match(/0x[0-9a-f]+/gi) || [])
        .slice(-2)
        .map((x) => Number(x));
      if (nums.length === 2) result[key] = nums;
    }
  }
  return result;
}
function validatePlan(config, source) {
  if (
    !source ||
    !guid.test(config.base) ||
    config.base !== source.id ||
    !["Gaming", "Balanced", "Battery Saver", "Custom"].includes(config.name)
  )
    throw Error("Conflict");
  for (const [key, pair] of Object.entries(config.values)) {
    if (
      !Object.hasOwn(options, key) ||
      !source.values[key] ||
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair.some((v) => !Number.isInteger(v) || v < 0 || v > options[key][2])
    )
      throw Error("Unsupported");
  }
  const all = { ...source.values, ...config.values };
  if (all.min && all.max && all.min.some((v, i) => v > all.max[i]))
    throw Error("Range");
}
function manager(run) {
  const list = async () => plans(await run("/list"));
  async function inspect(id) {
    const available = await list();
    const selected = available.find((x) => (id ? x.id === id : x.active));
    if (!selected) throw Error("Unsupported");
    const values = parseSettings(
      await run("/qh", selected.id).catch(() => run("/query", selected.id)),
    );
    return { available, id: selected.id, values };
  }
  async function create(config) {
    const source = await inspect(config.base);
    validatePlan(config, source);
    const id = randomUUID();
    await run("/duplicatescheme", source.id, id);
    try {
      await run("/changename", id, "NOVA " + config.name);
      for (const [key, pair] of Object.entries(config.values)) {
        const [group, param] = options[key];
        for (const [i, mode] of ["ac", "dc"].entries()) {
          if (source.values[key][i] !== pair[i])
            await run(
              "/set" + mode + "valueindex",
              id,
              group,
              param,
              String(pair[i]),
            );
        }
      }
      const check = await inspect(id);
      for (const [k, v] of Object.entries(config.values))
        if (String(check.values[k]) !== String(v))
          throw Error(
            "Verification failed: " +
              k +
              " expected " +
              v +
              ", received " +
              check.values[k],
          );
      return id;
    } catch (e) {
      await run("/delete", id).catch(() => {});
      throw e;
    }
  }
  return { list, inspect, create };
}
module.exports = { plans, parseSettings, validatePlan, manager, guid };
