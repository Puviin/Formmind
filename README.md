# FormMind - AI-Powered Form Filler

FormMind is an intelligent form-filling application that uses AI to extract question-answer pairs from filled forms and automatically fill blank forms using a knowledge base.

## Features

- **Document Upload**: Upload Word (.docx), Excel (.xlsx), and CSV (.csv) documents
- **AI Extraction**: Automatically extract Q&A pairs using OpenAI GPT-4o-mini
- **Answer Library**: Review, approve, and manage extracted Q&A pairs
- **Auto-Fill**: Automatically fill blank forms using approved answers
- **Vector Similarity**: Use AI embeddings to match questions intelligently
- **Document Management**: View, re-extract, and manage uploaded documents
- **Export/Import**: Export knowledge base and import Q&A pairs

## Tech Stack

- **Frontend**: Next.js 15, React 19, TypeScript, Tailwind CSS
- **UI Components**: shadcn/ui, Framer Motion
- **Backend**: Next.js API Routes
- **Database**: Supabase (PostgreSQL with pgvector)
- **File Storage**: Supabase Storage
- **AI**: OpenAI API (GPT-4o-mini, text-embedding-3-small)
- **Document Processing**: mammoth, exceljs, papaparse, docx-templates, xlsx-populate

## Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn
- Supabase account
- OpenAI API key

### Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd formmind
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**
   
   Copy `env.template` to `.env.local`:
```bash
   cp env.template .env.local
   ```
   
   Fill in your credentials:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   OPENAI_API_KEY=your_openai_api_key
   ```

4. **Set up Supabase Database**
   
   - Go to your Supabase project dashboard
   - Navigate to SQL Editor
   - Copy and paste the contents of `supabase-schema.sql`
   - Execute the SQL to create tables and indexes

5. **Create Supabase Storage Bucket**
   
   - Go to Storage in Supabase dashboard
   - Create a new bucket named `form-documents`
   - Make it public
   - Set file size limit to 10MB

6. **Run the development server**
   ```bash
   npm run dev
   ```
   
   Open [http://localhost:3000](http://localhost:3000) in your browser.

## Usage

### 1. Upload Filled Forms

1. Navigate to the **Upload** page
2. Drag and drop or select a filled form (.docx, .xlsx, or .csv)
3. Optionally add department and notes
4. Click **Upload Document**
5. Click **Extract Q&A Pairs** to process the document

### 2. Review in Answer Library

1. Go to the **Library** page
2. Browse extracted questions in the left panel
3. Click a question to see all its answers in the right panel
4. Review confidence scores (green >85%, yellow 70-85%, red <70%)
5. Approve, reject, or edit answers
6. Add manual answers if needed

### 3. Auto-Fill Blank Forms

1. Navigate to the **Auto-Fill** page
2. Upload a blank form
3. Select output format (Word, Excel, or JSON)
4. Click **Auto-Fill Form**
5. Review matches and confidence scores
6. Download the filled form

### 4. Manage Documents

1. Go to the **Documents** page
2. View all uploaded source documents
3. Download, re-extract, or delete documents
4. Track extraction status

### 5. Admin Functions

1. Navigate to the **Admin** page
2. View system statistics
3. Export knowledge base as JSON or CSV
4. Import Q&A pairs
5. Clear data (documents, questions, answers, or all)

## Project Structure

```
formmind/
├── app/                      # Next.js App Router
│   ├── page.tsx             # Dashboard
│   ├── upload/              # Upload page
│   ├── library/             # Answer Library page
│   ├── autofill/            # Auto-Fill page
│   ├── documents/           # Documents management page
│   ├── admin/               # Admin page
│   └── api/                 # API routes
│       ├── upload/          # File upload endpoint
│       ├── extract/         # Q&A extraction endpoint
│       ├── library/         # Library management endpoints
│       ├── autofill/        # Auto-fill endpoint
│       ├── stats/           # Statistics endpoint
│       ├── documents/       # Document management endpoints
│       ├── export/          # Export endpoint
│       ├── import/          # Import endpoint
│       └── admin/           # Admin endpoints
├── components/              # React components
│   ├── navbar.tsx          # Navigation bar
│   ├── toast.tsx           # Toast notifications
│   ├── file-upload.tsx     # File upload component
│   └── ui/                 # shadcn/ui components
├── lib/                    # Core libraries
│   ├── types.ts           # TypeScript type definitions
│   ├── supabase.ts        # Supabase client
│   ├── openai.ts          # OpenAI client
│   ├── parsers.ts         # Document parsers
│   ├── embeddings.ts      # Embedding utilities
│   ├── document-analyzer.ts   # Document analysis
│   ├── document-filler.ts     # Document filling
│   ├── document-validator.ts  # Document validation
│   ├── utils.ts           # Utility functions
│   └── database.types.ts  # Supabase database types
├── public/                # Static assets
├── supabase-schema.sql    # Database schema
├── env.template           # Environment variables template
└── package.json          # Dependencies

```

## API Routes

### Upload
- `POST /api/upload` - Upload and parse document

### Extract
- `POST /api/extract` - Extract Q&A pairs from document

### Library
- `GET /api/library` - Get questions with filters
- `PATCH /api/library/answers/[id]` - Update answer
- `DELETE /api/library/answers/[id]` - Delete answer
- `PATCH /api/library/questions/[id]` - Update question
- `DELETE /api/library/questions/[id]` - Delete question
- `POST /api/library/questions/[id]/answers` - Add manual answer
- `POST /api/library/bulk` - Bulk operations

### Auto-Fill
- `POST /api/autofill` - Auto-fill blank form

### Documents
- `GET /api/documents` - List all documents
- `DELETE /api/documents/[id]` - Delete document
- `POST /api/documents/[id]/re-extract` - Re-extract Q&A pairs

### Stats
- `GET /api/stats` - Get system statistics

### Admin
- `DELETE /api/admin` - Clear data
- `GET /api/export` - Export knowledge base
- `POST /api/import` - Import Q&A pairs

## Database Schema

### Tables

- **documents**: Stores uploaded document metadata
- **questions**: Stores unique questions with embeddings
- **answers**: Stores answers linked to questions

### Indexes

- Vector index on `questions.embedding` for similarity search
- Standard indexes on foreign keys and timestamps

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Yes |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anonymous key | Yes |
| `OPENAI_API_KEY` | OpenAI API key | Yes |
| `ADMIN_PASSWORD` | Admin page password | No |

## Troubleshooting

### Upload fails with "Invalid response: missing document data"

**Solution**: Ensure Supabase database tables are created and the storage bucket exists.

### Extraction fails with "No Q&A pairs found"

**Solution**: Verify the document contains clear question-answer patterns. Questions should end with "?" or have clear labels.

### Auto-fill returns empty matches

**Solution**: Ensure answers are approved in the Library. Only approved answers are used for auto-filling.

### Port 3000 is already in use

**Solution**: Next.js will automatically use port 3001. Access the app at `http://localhost:3001`.

## Development

### Build for production
```bash
npm run build
```

### Start production server
```bash
npm start
```

### Lint code
```bash
npm run lint
```

## Configuration

### Tailwind CSS

The app uses a custom theme with:
- Primary color: Electric Blue (#0EA5E9)
- Danger color: Deep Red (#EF4444)
- Warning color: Bright Yellow (#FBBF24)
- Glassmorphism effects
- Custom animations

### OpenAI Settings

- Model: GPT-4o-mini (for extraction and analysis)
- Embedding Model: text-embedding-3-small (1536 dimensions)
- Temperature: 0.2 (for consistent extraction)
- Retry logic: 3 attempts with exponential backoff

### Supabase Settings

- Vector extension enabled (pgvector)
- Cosine similarity for matching (threshold: 0.70 for auto-fill, 0.85 for deduplication)
- Row Level Security enabled with permissive policies for MVP

## Performance Considerations

- Documents limited to 10MB
- Excel files sampled if >5000 rows
- Embeddings cached in database
- Vector similarity search optimized with ivfflat index

## Security Notes

**This is an MVP with simplified security:**
- No authentication required
- All users can access all data
- RLS policies are permissive
- Admin functions are unprotected

**For production, implement:**
- User authentication (Supabase Auth)
- Proper RLS policies
- Admin role-based access control
- API rate limiting
- Input validation and sanitization

## License

This project is part of a hackathon submission.

## Support

For issues or questions, please check:
1. Environment variables are correctly set
2. Supabase database is set up
3. Storage bucket exists and is public
4. OpenAI API key is valid and has credits

## Acknowledgments

- Built with Next.js 15 and React 19
- UI components from shadcn/ui
- AI powered by OpenAI
- Database and storage by Supabase
