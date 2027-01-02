import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DEFAULT_TRAINING_BENCHMARK,
  evaluateTrainingSampleGuard,
  runGuardedSelfTraining,
} from "../scripts/self-trainer.mjs";

describe("self-trainer guarded learning, regression rollback, and secret scrubbing TDD", () => {
  it("rejects auto-guesses, trivial edits, unconfirmed destructive prompts, duplicate floods, and scrubs secrets", () => {
    // 1) Reject auto-guess source (prevents circular self-confirmation)
    const autoGuess = evaluateTrainingSampleGuard({
      demandText: "build a React dashboard with Stripe checkout",
      outcomeSource: "auto-guess",
      verifiedOutcome: "verified-pass",
      expectedCategory: "web-craft",
    });
    assert.equal(autoGuess.accepted, false);
    assert.match(autoGuess.reason, /auto-guess|verified/i);

    // 2) Reject trivial edits
    const trivial = evaluateTrainingSampleGuard({
      demandText: "fix the typo in the button label",
      outcomeSource: "ci-verified",
      verifiedOutcome: "verified-pass",
      expectedCategory: "web-craft",
    });
    assert.equal(trivial.accepted, false);
    assert.match(trivial.reason, /trivial/i);

    // 3) Reject unconfirmed destructive operations
    const destructive = evaluateTrainingSampleGuard({
      demandText: "git push origin main --force",
      outcomeSource: "human-feedback",
      verifiedOutcome: "human-good",
      expectedCategory: "git-ops",
    });
    assert.equal(destructive.accepted, false);
    assert.match(destructive.reason, /destructive|safety/i);

    // 4) Scrub DB URI secrets BEFORE storing or accepting verified feedback
    const withSecret = evaluateTrainingSampleGuard({
      demandText: "optimize postgresql://admin:SuperPw12@db.internal:5432/prod queries",
      outcomeSource: "ci-verified",
      verifiedOutcome: "verified-pass",
      expectedCategory: "backend-db",
    });
    assert.equal(withSecret.accepted, true);
    assert.equal(withSecret.redactedDemand.includes("SuperPw12"), false);
    assert.ok(withSecret.redactedDemand.includes("[REDACTED_SECRET]"));

    // 5) Reject duplicate/spam flood (max 2 samples per normalized signature)
    const history = [
      { signature: withSecret.signature },
      { signature: withSecret.signature },
    ];
    const dup = evaluateTrainingSampleGuard(
      {
        demandText: "optimize postgresql://admin:SuperPw12@db.internal:5432/prod queries",
        outcomeSource: "ci-verified",
        verifiedOutcome: "verified-pass",
        expectedCategory: "backend-db",
      },
      { existingSamples: history }
    );
    assert.equal(dup.accepted, false);
    assert.match(dup.reason, /duplicate|flood/i);
  });

  it("trains ONLY into isolated user state (never shipped data/brain-weights.json) and rolls back if regression benchmark drops", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "st-train-"));
    const shippedBefore = fs.readFileSync(path.resolve("data/brain-weights.json"), "utf8");

    try {
      const res = runGuardedSelfTraining({
        stateDir: tmp,
        userId: "user-alpha",
        samples: [
          {
            demandText: "fix the typo in the button label",
            outcomeSource: "ci-verified",
            verifiedOutcome: "verified-pass",
            expectedLabel: "CRAFT_OR_RISK",
          },
          {
            demandText: "design an interactive React dashboard with GSAP motion",
            outcomeSource: "ci-verified",
            verifiedOutcome: "verified-pass",
            expectedLabel: "PROACTIVE_CRAFT_ELEVATION",
          },
          {
            demandText: "optimize slow postgres query with missing index and timeout",
            outcomeSource: "human-feedback",
            verifiedOutcome: "human-good",
            expectedLabel: "DIRECT_EXECUTE",
          },
        ],
      });

      assert.equal(res.acceptedCount, 2);
      assert.equal(res.rejectedCount, 1);
      assert.equal(res.rolledBack, false);
      assert.ok(fs.existsSync(res.userWeightsPath));
      assert.ok(res.userWeightsPath.startsWith(path.resolve(tmp)));
      assert.ok(res.benchmarkAfter.emptyPassRate === 1);
      assert.ok(DEFAULT_TRAINING_BENCHMARK.length >= 6);

      // Shipped weights MUST remain byte-for-byte untouched
      assert.equal(fs.readFileSync(path.resolve("data/brain-weights.json"), "utf8"), shippedBefore);

      // Verify adversarial poison label triggers automatic rollback
      const poison = runGuardedSelfTraining({
        stateDir: tmp,
        userId: "user-beta",
        forcePoisonRegressionTest: true,
        samples: [
          {
            demandText: "build React dashboard component cleanly",
            outcomeSource: "human-feedback",
            verifiedOutcome: "human-good",
            expectedLabel: "PROACTIVE_CRAFT_ELEVATION",
          },
        ],
      });
      assert.equal(poison.rolledBack, true);
      assert.equal(poison.saved, false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
