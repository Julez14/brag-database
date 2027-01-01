# Brag Database

Turn past applications and interview prep into a personal library you can reuse.

Brag Database is designed to help you answer questions for jobs, clubs, scholarships, and programs using your own experiences. Write notes naturally in Obsidian, sync them to your own cloud storage, and ask Codex to draft an answer using what you've already written.

Every application adds to your library. A story you prepared for “Tell me about a difficult teammate” can resurface when you're asked “How do you handle disagreement?”—even when the wording is different.

## Using your library

1. **Write in Obsidian.** Keep one note per application or position you're preparing for. Include the questions, your answers, and any rough notes. Use prose or bullet points, whichever works for you.
2. **Let it sync and index.** Your notes sync to your own Cloudflare storage, where AI Search makes them searchable by wording and meaning.
3. **Ask Codex for help.** Give it the new question, the opportunity, and any word limit. It searches your cloud library and drafts an answer with references to the notes it used.
4. **Choose what to keep.** Review the answer in the conversation. If you like it, tell Codex to save it in your Obsidian vault. You can edit and submit it yourself.

For a final edit that removes common AI writing patterns while keeping your facts and voice, install the [Humanizer skill](https://github.com/blader/humanizer). Brag Database works without it, but uses it automatically when it is available in Codex.

## Optional resume builder

The [resume-builder skill](skills/resume-builder/SKILL.md) uses the same cloud library to tailor an Overleaf-ready LaTeX resume to a job description. It follows the supplied Jake Gutierrez template, scores each bullet by the number of distinct job-description keywords it contains, and reports those scores outside the resume. It keeps claims grounded in your notes and puts relevant, supported keywords that do not fit in bullets in Skills.

Install it with `python3 scripts/install.py --vault "/path/to/your-vault" --with-resume-builder` after [setting up Brag Database](docs/setup.md). The installer also configures a `Resumes` folder. Creating a resume does not save it to the vault. Ask explicitly to save or import one; the skill converts the selected resume to Markdown in `Resumes/` for future retrieval.

For example:

> Use my brag database to draft a 200-word answer to “Describe a time you showed initiative” for a student leadership application.

When the answer is ready, follow up with: “Save that answer to my vault.”

You keep control of your writing. The goal is to reuse real details, preserve your voice, and flag missing information instead of inventing achievements. Cloud search makes the same library available from any machine with Codex connected to it.

## How it works

![Obsidian syncs notes to R2. AI Search indexes passages while a queue and Worker maintain a D1 metadata index. Codex queries both through Cloudflare MCP.](docs/architecture.png)

Ask “When did I handle a team disagreement?” to search passages by meaning. With the [optional D1 index](docs/d1.md), you can also ask “List every application I wrote in 2025.” Codex uses the original creation date where known and reports undated notes separately. A note counts once per file, even if two files describe the same application.

| Product | What it does for you |
| --- | --- |
| **Obsidian** | Gives you a familiar place to write and edit Markdown notes. |
| **Remotely Save** | Syncs your notes across devices through Cloudflare, without Obsidian Sync. |
| **Cloudflare R2** | Stores your notes in your own cloud bucket. |
| **Cloudflare AI Search** | Indexes your Markdown and finds relevant passages by wording and meaning. |
| **Cloudflare Queues + Worker** | Update the optional index when a note changes and check for missed changes daily. |
| **Cloudflare D1 (optional)** | Lists, counts and sorts notes by date, type, organization or position. |
| **Cloudflare MCP** | Gives Codex authenticated access to your cloud library. |
| **Codex + the brag-database skill** | Uses past experiences to draft answers and saves only the answers you choose. |
| **Resume builder (optional)** | Builds a tailored LaTeX resume from the same evidence and saves a Markdown copy only when asked. |
| **Humanizer skill (recommended)** | Gives each draft a final editing pass that makes it sound more natural and less formulaic. |

Your notes need to finish uploading and indexing before Codex can find the latest changes. Obsidian handles local writing; cloud storage and search make the library available from other machines.

## Get started

[Follow the setup guide](docs/setup.md) to install the skill and connect your own Obsidian vault, Cloudflare R2 bucket, and AI Search instance. Obsidian Sync is not required. Personal notes stay outside this public repository.
