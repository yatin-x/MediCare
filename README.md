# MedAssist

**Patient-First Telehealth with AI-Assisted Clinical Documentation**

A telehealth web prototype where a patient books a video visit, the talk is saved as a transcript, and a rule-based **supervisor with specialised workers** drafts a SOAP note using only phrases that actually appear in the transcript. The doctor approves the note before the patient can see a summary.

> **Disclaimer:** MedAssist is a teaching prototype built for a university miniproject. It is **not a medical device**, uses **sample transcripts only (no real patient data)**, and must **not** be used for real care. It does not write prescriptions.

---

## Demo

<!-- Replace the line below with your video. See "How to add the demo video" in the instructions. -->
<video controls src="Screencast From 2026-11-27 10-42-57.mp4" title="Title"></video>

*Walkthrough: booking, video room, transcript, supervisor draft, allergy clash, doctor approval, patient summary.*

---

## The problem

After a video visit, the doctor writes the note from memory. A draft can record a medicine nobody said, miss an allergy that was already confirmed, or reach the patient looking like a prescription.

**MedAssist's rule:** a fact is stored only if its exact words are in the transcript, and the patient sees nothing until the doctor approves.

## How it works

| Step | What happens |
|---|---|
| 1. Capture | The patient books a slot and joins the video room. The talk is saved as a transcript on that visit. |
| 2. Check | The supervisor drafts a SOAP note from quoted phrases and opens review items. |
| 3. Decide | The doctor approves or rejects the note and each review item. |
| 4. Share | The patient reads a plain summary, labelled "a medicine mention is not a prescription". |

### Supervisor and workers

| Worker | Job | Runs when |
|---|---|---|
| Documentation | Keeps a phrase only if it is in the word list **and** occurs in the transcript | Always |
| Safety | Checks medicines against **confirmed** allergies, opens a clash review item | A medicine is mentioned or the chart has an allergy |
| Risk | Compares the rule-based urgency label with the learned label | Always |
| Follow-up | Drafts a return-visit message and waits for the doctor | Urgency is high or the talk asks for a return |
| Auditor | Flags a missing duration or a fact with no quote | Last |

### Fact statuses

Every stored fact is a `ClinicalAssertion` with a quote and one of: `extracted`, `uncertain`, `confirmed`, `rejected`. Only confirmed facts reach the patient report and the next visit.

### Is this AI?

- It is **agentic by design** (supervisor, conditional routing, memory across visits, audit step, human approval), but autonomy is deliberately limited for safety.
- Most logic is **rule-based**: a word list with quote spans, plus if-then rules for allergy clashes, follow-ups and audits.
- The **only machine learning** is urgency prediction: **TF-IDF + logistic regression** (scikit-learn) in a separate FastAPI service, shown beside a plain rule. If they disagree, the doctor sees the higher label and the fact stays `uncertain`.
- There is **no LLM and no RAG**. This was a deliberate choice so every line can be traced to a quote.

---

## Tech stack

| Part | Technology |
|---|---|
| Website | Next.js on Node |
| Video room | Socket.IO (call signalling) |
| Database | PostgreSQL with Prisma |
| Login | NextAuth |
| Urgency service | Python, FastAPI, scikit-learn |
| Tools | Git, VS Code or Cursor, Linux (Fedora) |

## Screens

| Screen | Purpose |
|---|---|
| Dashboard | Patient sees booked visits and open slots. Doctor sees the visit queue. |
| Video room | Doctor and patient join the call. Transcript is kept with the visit. |
| Doctor review | Draft, open clashes, and Approve / Reject buttons. |
| Patient report | Confirmed lines only, after approval. |

---

## Getting started

### Prerequisites

- Node.js (LTS) and npm
- PostgreSQL running locally
- Python 3.x (only needed for the learned urgency label)

### 1. Clone and install

```bash
git clone <YOUR-REPO-URL>
cd <YOUR-PROJECT-FOLDER>
npm install
```

### 2. Configure environment

Copy the example env file and fill in your values:

```bash
cp .env.example .env
```

Typical variables for this stack (match them to your own `.env.example`):

```env
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/medassist"
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="change-me"
```

### 3. Set up the database

```bash
npx prisma migrate dev
```

### 4. Run the site

```bash
npm run dev
```

Open http://localhost:3000.

### 5. (Optional) Start the urgency service

The visit works without it, because the rule-based urgency still runs. Start it when you want the learned label and the disagreement check.

```bash
cd <URGENCY-SERVICE-FOLDER>
pip install -r requirements.txt
uvicorn <MODULE>:app --port <PORT>
```

---

## Demo scenarios

| # | Scenario | What to expect |
|---|---|---|
| 1 | Normal visit | Summary appears only after approval, and medicine lines are labelled "not a prescription". |
| 2 | Allergy clash | A review item opens and the old confirmed allergy is **not** overwritten. |
| 3 | Rejected note | Extracted lines become `rejected` and are not copied to the next visit. |

Sample transcripts used in the demo:

- **Routine cold** (low urgency, no allergy flag)
- **Viral fever** (medium urgency, follow-up worker runs)
- **Chest pain with penicillin allergy** (high urgency, allergy clash with a mentioned medicine)

## Results (sample data)

| Check | Result |
|---|---|
| Grounding on 5 usable sample transcripts | 52 of 52 phrases tied to a quote |
| Medicine not said in the talk | 1 of 1 withheld |
| Unconfirmed allergy used on next visit | 0 of 2 leaks |
| Unit tests on memory rules | 14 |

These counts come from sample talks written by the team. They are a demo, not a clinical trial.

## Running the tests

```bash
npm test   # adjust to your actual test command
```

## Limitations

- Sample transcripts only, written by the team.
- The word list misses phrases it does not contain. The doctor can still read the transcript and reject the draft.
- The transcript is typed or pasted. Automatic speech-to-text is not included.
- Not for real clinical use.

## Future work

- A real speech-to-text step.
- A supervised trial on real notes, with a clinician counting errors.
- Prescriptions, payments and messages (deliberately out of scope).

---


## Team

School of Computer Science Engineering and Technology, Bennett University, Greater Noida, India (November 2026).

| Name | Enrollment No. |
|---|---|
| Anant Kumar Singh | E23CSEU2114 |
| Ujjawal Singh | E23CSEU2126 |
| Yatin Singh | E23CSEU2137 |

## References

Key papers behind the design are listed in the project report (AI scribe note errors, LLM summary hallucination, allergy list reconciliation, emergency triage models, TF-IDF, scikit-learn).