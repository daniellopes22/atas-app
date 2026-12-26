/**
 * @module lib/providerConfig
 * Disponibilidade dos provedores de nuvem (Google/Microsoft) por configuração.
 */
function configured(value: string | undefined): boolean {
  const trimmed = value?.trim();
  return Boolean(trimmed && !/^(undefined|null|your|seu|sua|placeholder|example|exemplo|client[_ -]?id|client[_ -]?secret|<)/i.test(trimmed));
}

export function getProviderAvailability() {
  const tenant = process.env.AZURE_AD_TENANT_ID?.trim();
  return {
    google: configured(process.env.GOOGLE_CLIENT_ID) && configured(process.env.GOOGLE_CLIENT_SECRET),
    microsoft: configured(process.env.AZURE_AD_CLIENT_ID) && configured(process.env.AZURE_AD_CLIENT_SECRET) &&
      (!tenant || (configured(tenant) && /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(tenant))),
  };
}
