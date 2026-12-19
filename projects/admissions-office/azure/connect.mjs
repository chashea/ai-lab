// Recover the non-secret release configuration from a deployed office.
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';

const az=(...args)=>JSON.parse(execFileSync('az',[...args,'--only-show-errors','-o','json'],{encoding:'utf8'}));
const app=process.argv[2];
if (!app || !/^shea-admissions-[0-9a-f]{8}$/.test(app))throw Error('Pass the deployed Shea container app name.');
const params=['-g','rg-shea-admissions','-n',app];
const site=az('containerapp','show',...params);
const auth=az('containerapp','auth','show',...params);
const aad=auth.identityProviders.azureActiveDirectory;
const owner=az('ad','signed-in-user','show','--query','id');
const tenant=az('account','show','--query','tenantId');
const allowed=aad.validation.defaultAuthorizationPolicy.allowedPrincipals.identities;
const vars=Object.fromEntries(site.properties.template.containers[0].env.map(item=>[item.name,item.value]));
if(!auth.platform.enabled || !aad.enabled || allowed.length!==1 || allowed[0]!==owner ||
    owner!==vars.SHEA_OWNER || site.properties.configuration.ingress.fqdn!==new URL(vars.SHEA_ORIGIN).hostname ||
    aad.registration.openIdIssuer!=='https://login.microsoftonline.com/'+tenant+'/v2.0')
  throw Error('The signed-in owner, app and tenant must match');
const cfg={
  app,owner,tenant,client:aad.registration.clientId,mid:vars.AZURE_CLIENT_ID,url:vars.SHEA_ORIGIN,
  kv:'shea-kv-'+app.slice(-8),storage:vars.SHEA_STORAGE,rg:site.id.split('/providers/')[0],
  site:site.id,env:site.properties.managedEnvironmentId,identity:Object.keys(site.identity.userAssignedIdentities)[0],
  model:vars.OFFICE_AI_MODEL,agent:vars.OFFICE_HOSTED_AGENT_ID,store:vars.OFFICE_POLICY_STORE_ID,
};
mkdirSync('.admissions-data',{recursive:true,mode:0o700});
writeFileSync('.admissions-data/azure.json',JSON.stringify(cfg),{mode:0o600});
console.log('Connected to',cfg.url);
