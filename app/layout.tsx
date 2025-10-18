import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Navbar } from '@/components/navbar';
import { ToastProvider } from '@/components/toast';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'FormMind - AI-Powered Form Filler',
  description: 'Intelligent form filling using AI to extract, manage, and auto-fill question-answer pairs from documents.',
  keywords: ['AI', 'form filling', 'document processing', 'automation', 'Q&A extraction'],
  authors: [{ name: 'FormMind Team' }],
  viewport: 'width=device-width, initial-scale=1',
  robots: 'index, follow',
  openGraph: {
    title: 'FormMind - AI-Powered Form Filler',
    description: 'Intelligent form filling using AI to extract, manage, and auto-fill question-answer pairs from documents.',
    type: 'website',
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'FormMind - AI-Powered Form Filler',
    description: 'Intelligent form filling using AI to extract, manage, and auto-fill question-answer pairs from documents.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <body className={`${inter.className} h-full bg-background text-foreground antialiased`}>
        <ToastProvider>
          <div className="min-h-full flex flex-col">
            <Navbar />
            <main className="flex-1">
              {children}
            </main>
            <footer className="border-t border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
              <div className="container mx-auto px-4 py-6">
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <div className="flex items-center space-x-2">
                    <span>© 2024 FormMind</span>
                    <span>•</span>
                    <span>AI-Powered Form Filling</span>
                  </div>
                  <div className="flex items-center space-x-4">
                    <a 
                      href="/admin" 
                      className="hover:text-foreground transition-colors"
                      title="Admin Panel"
                    >
                      Admin
                    </a>
                  </div>
                </div>
              </div>
            </footer>
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}