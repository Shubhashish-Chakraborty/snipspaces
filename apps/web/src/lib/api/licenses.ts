/** The licence list written by the build (third-party-licenses.plugin.ts). */
import { z } from 'zod';

const licensesSchema = z.object({
  packages: z.array(
    z.object({
      name: z.string(),
      version: z.string(),
      license: z.string(),
      homepage: z.string(),
      text: z.string(),
    }),
  ),
});

export type ThirdPartyPackage = z.infer<typeof licensesSchema>['packages'][number];

export async function fetchLicenses(): Promise<ThirdPartyPackage[]> {
  const response = await fetch('/licenses.json');
  if (!response.ok) throw new Error(`Could not load the licence list (${response.status}).`);
  return licensesSchema.parse(await response.json()).packages;
}
