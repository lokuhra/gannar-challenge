# Plan to 100/100

Written 2026-12-18 by the supervisor, at the owner's request ("quiero llegar a 100"). Each gap below comes from one of three sources: the rubric, the README [Known limitations](../README.md#known-limitations), or the comparison with the other public solutions. Every gap is turned into a task in [IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md), and every task has its own verification.

## Gap map (rubric category -> what costs points today -> task)

| Category (points) | Gap today | Task |
|---|---|---|
| Money consistency (25) | **Prod still exposes C1 and C2.** C1: settle, learn the result, bet again. C2: correlated legs on the same event. Either one is an automatic fail if found | T47b review, merge, redeploy |
| | Cancel before reserve, settle while the reserve is uncommitted, and a reused key with another field are not proven by tests | T54 |
| | Risk counters are updated in a second transaction, so a crash between the two loses one event and there is a short lag (D121) | T56 |
| Risk (20) | Hot-event liability on one counter has no measured evidence | T54 |
| | Counter lag and the counter lost on a crash | T56 |
| Infra and diagrams (15) | AWS is a design plus a cost model, not deployed and not measured | T63 (owner decision) |
| | Diagram 1 does not show login, per-player demo outcomes or shards | T62 |
| Performance (15) | The last full-rate run failed under agent contention, and the last clean one is from this morning | T60 |
| | With one replica down the service sheds above about 700 req/s (CA-6 asks for 1,000) | T58 |
| | Public p99: settle 846 ms, bet 355 ms (CA-5 asks for < 300 ms) | T59 |
| | There is no load test through the public URL | T61 |
| Front, simulator, back office (10) | Back office not fully in GANNAR style; no player login; EUR shown | T53, T55, T52 |
| | No live operations view to show "where the time goes" in the video | T64 |
| Judgement and AI (10) | AI.md not final; no video; no reviewer guide | T43, T44, T65 |
| Code quality and tests (5) | Nothing open. Keep the gates green | (all) |

## Phases and checkpoints

1. **Safety now.** T47b passed its re-review: C1 and N1-N4 are fixed. T47c fixes what the re-review found: a CPU denial of service from per-player live pricing, compatibility with the bets open in prod today, and the instance boundary. Then review T47c, merge T47/T47a/T47b and T48b-e, run the full main verification, then redeploy (owner OK).
   *Checkpoint:* public smoke passes, and a manual attempt at C1 and C2 against prod is refused.
2. **Money and risk at full marks:** T54, then T56.
   *Checkpoint:* crash test, settle storm and reconciliation are clean, and p99 has not moved.
3. **Performance at full marks:** T58, T59, T60 (agents paused during the run), then T61.
   *Checkpoint:* every CA-5 and CA-6 number in the README links to a passing run.
4. **Product:** T53, T55, T52, T64, then T62.
   *Checkpoint:* e2e and axe pass on every page in en/es/pt, and the screenshots match gannar.com.
5. **Delivery:**
   - T65 reviewer guide;
   - T42 README final;
   - T43 AI.md final;
   - T44 video script (the owner records it);
   - T40 security review of the deployed system;
   - T45 rubric self-check (every CA linked to evidence);
   - T46 publish (owner OK).
6. **Optional:** T63 AWS proof run; then T49 and T51 if time is left.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| A new feature brings in a money bug again (as T47 did) | Automatic fail | Every money or demo-result change gets an independent adversarial review before merge, and from now on that is a rule |
| Home uplink or Cloudflare tunnel caps public throughput | Performance points | Measure it (T61), state it in the README, and keep the local and AWS numbers as the capacity proof |
| Agents loading the machine spoil the measurements | Performance points | Pause both agents during T60, T61 and T58 runs |
| Reviewers' traffic hits the per-IP limits and reads them as failures | Front and performance | The reviewer guide (T65) explains the limits and gives the simulator and the k6 script with the provider key, sent privately |
