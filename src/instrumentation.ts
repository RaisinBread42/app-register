import {ENV, NODE_RUNTIME} from '@/lib/constants';

/**
 * Runs once when a Next.js server starts. [142] On the Node.js server, with a malware scanner set up, it starts the watch
 * that keeps clamd's signatures current (watchScannerSignatures).
 */
export async function register() {
  if (process.env[ENV.nextRuntime] === NODE_RUNTIME) {
    const {watchScannerSignatures} = await import('@/lib/services/scanner-check');
    watchScannerSignatures();
  }
}
