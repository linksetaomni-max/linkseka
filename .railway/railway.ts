import { defineRailway, github, project, service, volume } from "railway/iac";

export const partial = "linkseka";
export default defineRailway(() => {
  const linksekaVolume = volume("linkseka-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "iad", sizeMB: 500 });
  const linkseka = service("linkseka", {
    source: github("linksetaomni-max/linkseka", { branch: "main", checkSuites: false }),
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    replicas: { "iad": 1 },
    volumeMounts: { "/app/data": linksekaVolume },
  });

  return project("miraculous-optimism", {
    variables: { managed: false },
    resources: [linkseka, linksekaVolume],
  });
});
