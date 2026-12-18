import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // core e db são consumidos direto do código-fonte TypeScript (sem dist).
  transpilePackages: ['@atelie/core', '@atelie/db'],
  // O driver do banco tem binário nativo: fica fora do pacote do Next.
  serverExternalPackages: ['@libsql/client'],
};

export default nextConfig;
