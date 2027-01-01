/**
 * V6 Subagent Dispatch Compiler:
 * Maps Wave 0-2 streams to typed host agents, optimal model tiers (flash vs inherit),
 * disjoint writeGlobs/doNotTouch boundaries, and an explicit REQUIRED return contract.
 */

const AGENT_TYPE_MAP = {
  architectureRefactor: { type: "code-architect", model: "inherit", workspace: "inherit" },
  debuggingRace: { type: "self", model: "inherit", workspace: "inherit" },
  databaseMigrations: { type: "database-reviewer", model: "inherit", workspace: "share" },
  backendApi: { type: "architect", model: "inherit", workspace: "share" },
  frontendUi: { type: "react-reviewer", model: "inherit", workspace: "share" },
  infraDeploy: { type: "deployment-expert", model: "inherit", workspace: "share" },
  mediaPipeline: { type: "self", model: "inherit", workspace: "share" },
};

const CLUSTER_DEFAULT_GLOBS = {
  architectureRefactor: ["src/**", "packages/**"],
  debuggingRace: ["src/**", "tests/**"],
  databaseMigrations: ["migrations/**", "prisma/**", "src/db/**"],
  backendApi: ["src/api/**", "services/**", "server/**"],
  frontendUi: ["src/app/**", "src/components/**", "apps/web/**"],
  infraDeploy: [".github/**", "infra/**", "deploy/**"],
  mediaPipeline: ["media/**", "remotion/**", "scripts/**"],
};

function stripTrailingSlashes(str) {
  let end = str.length;
  while (end > 0 && str.charCodeAt(end - 1) === 47) end -= 1;
  return end === str.length ? str : str.slice(0, end);
}

function isRepoSubpath(str) {
  const parts = str.split("/");
  if (parts.length < 2) return false;
  return parts.every((seg) => /^[a-z0-9_-]+$/i.test(seg));
}

function extractWriteGlobs(ws) {
  if (Array.isArray(ws.writeGlobs) && ws.writeGlobs.length > 0) return ws.writeGlobs;
  const contract = ws.scopeContract || "";
  const globs = [];
  const parenPaths = [...contract.matchAll(/\(([A-Za-z0-9_./\\-]+)\)/g)].map((m) => m[1].replace(/\\/g, "/"));
  for (const p of parenPaths) globs.push(p.endsWith("/**") ? p : `${stripTrailingSlashes(p)}/**`);
  if (globs.length === 0) {
    const ownMatches = [...contract.matchAll(/\b(?:Own(?:\s+migrations\s+in)?|Packages:)\s+([^.\n&]+)/gi)];
    for (const m of ownMatches) {
      for (const seg of m[1].split(/[,&\s]+/)) {
        const clean = stripTrailingSlashes(seg.trim().replace(/\\/g, "/"));
        if (clean && isRepoSubpath(clean)) {
          globs.push(`${clean}/**`);
        }
      }
    }
  }
  if (globs.length > 0) return Array.from(new Set(globs));
  return CLUSTER_DEFAULT_GLOBS[ws.cluster] || ["src/**"];
}

function chunkPackets(packets, maxConcurrent) {
  const size = Math.max(1, maxConcurrent || 1);
  const waves = [];
  for (let i = 0; i < packets.length; i += size) {
    waves.push(packets.slice(i, i + size).map((p) => p.workstreamId));
  }
  return waves;
}

export const REQUIRED_SUBAGENT_RETURN_CONTRACT = [
  "REQUIRED RETURN FIELDS (no prose-buried verdicts):",
  "- status: DONE | BLOCKED | NEEDS_REHARNESS",
  "- changedFiles: exact list of created/modified paths inside writeGlobs",
  "- verifyOutput: command run + exact exit code / observed pass/fail count",
  "- openRisks: unresolved cross-module assumptions or security warnings",
].join("\n");

export function compileSubagentDispatchPlan({
  workstreamBlueprint = null,
  modelProfile = {},
  hostRuntime = {},
  antiSlopContract = null,
  vpuApu = null,
  protectedInvariants = [],
} = {}) {
  const canSubagent = Boolean(modelProfile.useSubagents && hostRuntime.hasSubagents !== false);
  const maxConcurrent = canSubagent ? (modelProfile.profile === "reasoning" ? 4 : 2) : 0;

  if (!workstreamBlueprint || !canSubagent) {
    return {
      enabled: false,
      maxConcurrent: 0,
      executionOrder: "inline-sequential",
      dispatchWaves: [],
      packets: [],
    };
  }

  const w1 = (workstreamBlueprint.waves || []).find((w) => w.id === "wave-1");
  const streams = w1?.workstreams || [];
  const doNotTouchGlobal = protectedInvariants.length ? [`Protected: ${protectedInvariants.join(", ")}`] : [];

  const packets = streams.map((ws) => {
    const mapped = AGENT_TYPE_MAP[ws.cluster] || { type: "self", model: "inherit", workspace: ws.parallelizable ? "share" : "inherit" };
    const writeGlobs = extractWriteGlobs(ws);
    const readFiles = [ws.leadSkill?.path, ws.rule?.path].filter(Boolean);
    const visualQa = ws.cluster === "frontendUi" || (vpuApu?.vpu?.active && ws.cluster === "mediaPipeline");

    return {
      workstreamId: ws.id,
      cluster: ws.cluster,
      subagentType: mapped.type,
      recommendedModel: ws.parallelizable ? mapped.model : "inherit",
      workspaceMode: ws.parallelizable ? mapped.workspace : "inherit",
      dependsOn: ws.dependsOn || ["wave-0"],
      writeGlobs,
      doNotTouch: doNotTouchGlobal.concat(
        streams.filter((o) => o.id !== ws.id).map((o) => `${o.id} owned paths`)
      ),
      readFiles,
      visualQaAgent: visualQa ? { type: "browser", model: "flash", check: "Inspect rendered UI/frame state & console errors" } : null,
      brief: [
        `Role: ${ws.title} Specialist (${mapped.type}).`,
        readFiles.length ? `Skill/Rule Context: Read ${readFiles.join(" and ")}.` : "Follow Wave 0 contract.",
        `Write Scope: ${writeGlobs.join("; ")}.`,
        doNotTouchGlobal.length ? `Do Not Modify: ${doNotTouchGlobal.join("; ")}.` : "",
        antiSlopContract?.securityDisciplineGates?.length
          ? `Security Gates: ${antiSlopContract.securityDisciplineGates[0]}`
          : "",
        REQUIRED_SUBAGENT_RETURN_CONTRACT,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  });

  return {
    enabled: true,
    maxConcurrent,
    executionOrder: packets.filter((p) => p.workspaceMode === "share").length >= 2 ? "wave-parallel-shared" : "wave-staged",
    dispatchWaves: chunkPackets(packets, maxConcurrent),
    packets,
  };
}
