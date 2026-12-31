export function checkoutPolicyPaths(version: string | undefined) {
  if (!version || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(version)) return null;
  return {
    version,
    terms: `/docs/${version}/terminos.pdf`,
    privacy: `/docs/${version}/privacidad.pdf`,
  };
}
