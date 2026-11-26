# Next Opportunity Switch: Autonomous Agent & SRE Workflow System

> **Built for the Flip the Switch Hackathon (Nov 4–7, 2026)**  
> *Co-hosted by WeMakeDevs & DevTools Academy, powered by Switch AI (SandboxAQ).*

---

## 🎯 Overview & Product Vision

**Next Opportunity** is an AI job-matching companion that scores job postings against candidate CVs. However, third-party career portals (Workday, Ashby, Greenhouse, custom ATS) frequently change their DOM layout or lack Schema.org structured markup. When this happens, candidate browser extensions fail to parse the page, or candidates disagree with scoring assessments.

**Next Opportunity Switch** bridges this gap by introducing **Switch (SandboxAQ)** as an active, autonomous engineering teammate inside **Slack**. When users report unsupported sites or question match scores, Switch steps in:
1. **Workflow 1: Auto-PR Parser Generator**: Consumes Tier 0 in-browser DOM snapshots (defeating CAPTCHAs and anti-bot defenses), generates production-ready TypeScript extractors and Vitest unit tests, verifies test execution in seconds, and automatically opens a GitHub Pull Request against the repository.
2. **Workflow 2: Match Score Feedback Triage**: Diagnoses user score disputes, categorizing root causes (ontology gaps, parser truncations, or hard filter mismatches) and recommending actionable resolutions in Slack threads.

---

## 🏗 Architecture & System Topology

```mermaid
flowchart TB
    subgraph Browser["Candidate Layer (Zero-Block)"]
        Ext["Next Opportunity Chrome Companion"]
        Snap["Tier 0 Live DOM Snapshot\n(Sanitized, authenticated in human session)"]
        Ext --> Snap
    end

    subgraph CoreProduct["Next Opportunity SaaS (Core App)"]
        ApiMissed["POST /jobs/missed-job"]
        ApiFeedback["POST /jobs/feedback"]
        CoreDb[("SQLite Database\n(MissedJobReport, JobFeedback)")]
        SlackNotifier["Slack Block Kit Emitter"]
        
        Snap --> ApiMissed
        ApiMissed --> CoreDb
        ApiFeedback --> CoreDb
        ApiMissed --> SlackNotifier
        ApiFeedback --> SlackNotifier
    end

    subgraph SlackOps["Slack & Switch Collaboration Room"]
        Channel["#next-opp-ops Channel"]
        Card["Block Kit Card: [⚡ Generate Parser PR]"]
        SlackNotifier --> Card
        Card --> Channel
    end

    subgraph SwitchAgentApp["Next Opportunity Switch (Our Application)"]
        SwitchBridge["Switch Agent Protocol & Webhook Gateway"]
        Orchestrator["Workflow State Machine"]
        SwitchDb[("switch.db (SQLite)")]

        subgraph MCPServer["Model Context Protocol (MCP) Server"]
            DomTool["inspect_dom_snapshot"]
            CodeGenTool["generate_extractor"]
            TestTool["run_extractor_test (Vitest)"]
            GitTool["create_git_pr"]
            TriageTool["triage_match_feedback"]
        end

        Channel <-->|"Switch Protocol"| SwitchBridge
        SwitchBridge --> Orchestrator
        Orchestrator <--> SwitchDb
        Orchestrator --> MCPServer
    end

    subgraph TargetRepo["Local / Remote Target Repository"]
        Extractors["apps/extension/src/content/extractors/"]
        Detector["apps/extension/src/content/detector.ts"]
        Specs["apps/extension/src/content/extractors/*.spec.ts"]
        
        MCPServer -->|"Writes code & runs Vitest"| Extractors
        MCPServer -->|"Pushes branch & opens PR"| Github["GitHub Pull Request"]
        MCPServer -->|"Posts PR Link in thread"| Channel
    end
```

---

## ⚡ The Silver Bullet: Tier 0 Client DOM Snapshots

Traditional web scrapers (Playwright/Puppeteer/curl) fail against enterprise career portals protected by Cloudflare Turnstile, Datadome, or login walls. Additionally, AI agents must **never attempt to bypass or solve CAPTCHAs**.

**Our Solution**: The Next Opportunity Chrome extension executes directly inside the candidate's active, human-authenticated browser session. When the candidate clicks *"Report Unsupported Job Page"*, the extension:
1. Strips non-essential elements (`<script>` excluding `application/ld+json`, `<style>`, `<svg>`, heavy images).
2. Captures a clean, 50–100 KB sanitized DOM snapshot.
3. Transmits it with the report payload.

**Result**: 100% bypass of CAPTCHAs, bot defenses, and IP bans without any outbound scraping infrastructure!

---

## 🛠 Model Context Protocol (MCP) Tools

This application implements Anthropic's **Model Context Protocol (MCP)** via `@modelcontextprotocol/sdk`. The tools are accessible both in-process and via standalone stdio/SSE transport:

| MCP Tool Name | Type | Description | Output |
| :--- | :--- | :--- | :--- |
| **`execute_auto_pr_workflow`** | **Macro-Tool** | **Deterministic end-to-end pipeline**: inspects DOM snapshot, writes TypeScript extractor, executes Vitest tests to verify correctness, and creates a GitHub Pull Request branch. | `status`, `branchName`, `pullRequestUrl`, `testOutput` |
| `inspect_dom_snapshot` | Step Tool | Analyzes Tier 0 snapshot HTML and JSON-LD to detect job metadata and optimal CSS selectors. | `DomInspectionResult` (confidence, selectors, previews) |
| `generate_extractor` | Step Tool | Creates `<domain>.extractor.ts`, Vitest unit test spec, and auto-registers the adapter in `detector.ts`. | `CodeGenResult` (file paths, source code) |
| `run_extractor_test` | Step Tool | Programmatically executes Vitest against the generated spec in the extension package. | `TestRunResult` (pass/fail status, test execution output) |
| `create_git_pr` | Step Tool | Creates a feature branch, commits extractor files, and creates a GitHub Pull Request. | `GitPrResult` (branch name, PR URL) |
| **`triage_match_feedback`** | **Triage Tool** | Diagnoses score disputes against job requirements to flag ontology gaps or hard filter mismatches. | `SwitchFeedbackTriageResult` (category, root cause, suggested action) |

---

## 🔌 Connecting to Switch Console (SandboxAQ)

To connect this application to **Switch Console** as an AI teammate in your team's Slack channels:

1. Open **Switch Console.app**.
2. Go to **Settings** $\to$ **MCP Servers** $\to$ **Add MCP Server**.
3. Configure the server:
   * **Name**: `Next Opportunity Agent`
   * **Transport**: `stdio`
   * **Command**: `node`
   * **Args**: `["/Users/virattripathi/myprojects/next-opportunity-switch/dist/mcp/mcp.server.js"]`
4. In Slack, invite your Switch Bot to the channel (`/invite @Switch`).
5. When a missing job alert appears, simply mention the bot:
   > `@Switch generate parser PR for this job`
6. Switch’s agent automatically calls `execute_auto_pr_workflow`, verifies the extractor passes unit tests in `next-opportunity`, creates the branch, and replies directly in the thread with the live PR link!

---

## 🚀 Getting Started

### Prerequisites
* Node.js v22+ or v24+
* pnpm v9+ or v12+

### 1. Installation
```bash
# Clone the repository
git clone https://github.com/virTripathi/next-opportunity-switch.git
cd next-opportunity-switch

# Install dependencies
pnpm install

# Initialize local SQLite database
pnpm db:push
```

### 2. Run the Development Server
```bash
pnpm start:dev
# Server starts at http://localhost:3010
```

### 3. Run Standalone MCP Stdio Server
```bash
pnpm mcp:server
```

### 4. Run End-to-End Verification
```bash
npx tsx scripts/test-workflow.ts
```

Output:
```
🧪 Starting Switch Workflow End-to-End Verification...

--- Step 1: DOM Inspection Tool ---
✅ DOM Inspection passed! (confidence: 0.95)

--- Step 2: Code Generation Tool ---
✅ Code Generation passed! (extractor & spec created, registered in detector.ts)

--- Step 3: Sandboxed Vitest Execution ---
 ✓ src/content/extractors/ashbyhq.extractor.spec.ts (2 tests) 58ms
Test passed: true (1144ms)
✅ Sandboxed Vitest verification passed!

--- Step 4: Discrepancy Evaluator (Feedback Triage) ---
4a. Short markdown triage category: PARSER_TRUNCATION
✅ Parser truncation triage passed!
4b. Skill gap triage category: ONTOLOGY_GAP
Root cause: Candidate claims skills (kubernetes, go) required by job, but skill ontology did not match them in CV extraction.
✅ Skill ontology gap triage passed!

🎉 ALL SWITCH WORKFLOW VERIFICATIONS PASSED SUCCESSFULLY!
```

---

## 📊 Database Schema (`switch.db`)

Lightweight, production-ready SQLite state storage:
* **`WorkflowRun`**: Tracks execution lifecycle (`QUEUED` $\to$ `ANALYZING` $\to$ `EXECUTING` $\to$ `COMPLETED` / `FAILED`), Slack thread references, and error logs.
* **`ParserJob`**: Records target domain, DOM snapshot, generated extractor file paths, Vitest test results, Git branch, and PR URL.
* **`FeedbackTriage`**: Records score disputes, root cause categorization (`ONTOLOGY_GAP`, `PARSER_TRUNCATION`, `USER_MISUNDERSTANDING`), and recommended actions.
* **`McpAuditLog`**: Complete audit trail of every MCP tool invocation with execution duration and payloads.

---

## 👥 Hackathon Team & Credits
* **Developer**: Virat Tripathi
* **Target Application**: [Next Opportunity](https://github.com/virTripathi/next-opportunity)
* **Agent Platform**: [Switch (SandboxAQ)](https://github.com/sandbox-quantum/switch)
* **Hackathon**: Flip the Switch Hackathon (WeMakeDevs & DevTools Academy)

