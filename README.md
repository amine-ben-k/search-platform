# Search Platform

Upload PDFs, Word documents, videos and audio, then search for any word inside them.
Clicking a result opens the PDF at the right page with the word highlighted, or plays the video from the exact second the word is said.

- **Live app:** https://search-platform-one.vercel.app/
- **Test login:** aminebk339@gmail.com / Amine@12345

**Built with:** Next.js (hosted on Vercel), Supabase (login, database, file storage) and OpenAI Whisper (speech to text).

---

## How it works

### 1. Upload
- Files go straight from your browser to Supabase Storage, in 6 MB pieces. If your connection drops, only the current piece is sent again.
- Max file size is 50 MB.
- Every user has their own private folder. Nobody else can see your files.

### 2. Turning files into text
After the upload, the server reads the file and pulls out its text:

| File type | How we get the text | What we remember |
|---|---|---|
| PDF | read page by page (`unpdf`) | the page number |
| Word / text files | read directly (`mammoth`) | the position in the document |
| Video / audio | the sound is sent to OpenAI Whisper, which writes down what is said | the second it was said |

The text is then cut into small passages (about a paragraph, or about 20 seconds of video) and saved in the database.
OpenAI is only used here, once per video, never when searching.

### 3. Searching
- Search runs inside the database (Postgres full-text search), so it's fast and free.
- Words are matched by their root, so "running" also finds "run".
- You can use `"exact phrase"`, `-word` to exclude a word, and `OR`.
- An index (like the index at the back of a book) finds matches instantly. In a test with 300,000 passages, searches took 3 to 50 ms.
- You only ever search your own files.

### 4. Opening a result
- **PDF:** opens at the right page with your words highlighted.
- **Video / audio:** starts playing at the right second, with the transcript highlighted.
- A sidebar shows every other match in the same file.

---

## Scaling to 1 million files
- Process uploads with a job queue instead of right after upload, so nothing gets lost under heavy load.
- Move search to a dedicated search engine (like Elasticsearch or Typesense) once there are tens of millions of passages.
- Add AI "meaning" search, so "car" also finds "vehicle".
- Put a CDN in front of videos and self-host Whisper to cut costs.

## Cost
| Scale | Monthly cost |
|---|---|
| Demo | about $0 (free plans) |
| 1,000 files | about $25 to $45 |
| 1 million files | about $2,000 to $4,000, plus a search server |

Transcribing video with OpenAI costs about $0.36 per hour of video, paid once per file.

---

## Project structure
```
supabase/migration.sql      database tables, security rules and the search function
src/app/(app)/page.tsx      search page
src/app/(app)/library/      upload and file list
src/app/(app)/files/[id]/   file viewer (PDF, document, video)
src/app/api/files/[id]/     server code that extracts text and transcribes
src/lib/processing/         text extraction, splitting and transcription
```

## Run locally
```bash
cp .env.example .env.local   # ask me for the Supabase keys
npm install
npm run dev                  # open http://localhost:3000
```
