import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {parseEnv} from 'node:util';
const cfg=JSON.parse(readFileSync('.admissions-data/azure.json','utf8'));
const local=cfg.agent ? {OFFICE_HOSTED_AGENT_ID:cfg.agent,OFFICE_AI_MODEL:cfg.model} : parseEnv(readFileSync('.env.local','utf8'));
const policy=cfg.store ? {ready:true,store:cfg.store} : JSON.parse(readFileSync('.admissions-data/policies.json'));
const az=(...args)=>execFileSync('az',[...args,'--only-show-errors','-o','tsv'],{encoding:'utf8'}).trim();
const api='?api-version=2025-01-01';
const root='https://management.azure.com'+cfg.site;
const bearer=az('account','get-access-token','--query','accessToken');
async function arm(path='',method='GET',body){
  const res=await fetch(root+path+api,{method,body:JSON.stringify(body),headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'}});
  const d=await res.json().catch(()=>({}));
  if(!res.ok){
    console.error('ARM',res.status,d.error?.code,String(d.error?.message).replace(/sk-\S+/g,'[redacted]').slice(0,360));
    process.exit(1);
  }
  return d.properties;
}
const action=process.argv[2];
if(action==='auth'){
  await arm('/authConfigs/current','PUT',{properties:{
    platform:{enabled:true},globalValidation:{unauthenticatedClientAction:'RedirectToLoginPage',redirectToProvider:'azureactivedirectory'},
    identityProviders:{azureActiveDirectory:{enabled:true,
      registration:{clientId:cfg.client,clientSecretSettingName:'entra-login',openIdIssuer:'https://login.microsoftonline.com/'+cfg.tenant+'/v2.0'},
      validation:{allowedAudiences:[cfg.client,'api://'+cfg.client],defaultAuthorizationPolicy:{allowedPrincipals:{identities:[cfg.owner]}}}
    }}
  }});
  console.log('Authentication configured');
} else if(action==='status' || action==='open') {
  const p=await arm();
  console.log(p.provisioningState,p.runningStatus,p.latestReadyRevisionName,p.configuration?.ingress?.external,p.configuration?.ingress?.fqdn);
  if(p.provisioningState!=='Succeeded')process.exit(0);
  const auth=await arm('/authConfigs/current');
  const aad=auth.identityProviders?.azureActiveDirectory;
  const allowed=aad?.validation?.defaultAuthorizationPolicy?.allowedPrincipals?.identities;
  if(!auth.platform?.enabled || !aad?.enabled || aad.registration.clientId!==cfg.client ||
     aad.registration.openIdIssuer!=='https://login.microsoftonline.com/'+cfg.tenant+'/v2.0' ||
     allowed?.length!==1 || allowed[0]!==cfg.owner ||
     auth.globalValidation.unauthenticatedClientAction!=='RedirectToLoginPage')throw Error('Owner-only policy required');
  console.log('Verified single owner, tenant and authentication enforcement');
  if(action==='open' && !p.configuration.ingress.external){
    az('containerapp','ingress','enable','--name',cfg.app,'--resource-group',cfg.rg.split('/').at(-1),'--type','external','--target-port','3100','--transport','auto','--query','name');
  }
} else if(action==='deploy' || action==='update'){
  if(!policy.ready || !local.OFFICE_HOSTED_AGENT_ID)throw Error('Office configuration missing');
  const files=readdirSync('.').filter(n=>n.endsWith('.mjs')&&!n.endsWith('.test.mjs')&&!n.startsWith('setup-')&&n!=='smoke.mjs');
  const bundle=execFileSync('tar',[...(process.platform==='darwin'?['--no-xattrs','--no-mac-metadata']:[]),'--exclude=.DS_Store','--exclude=.env*','--exclude=._*','-czf','-',...files,'schema.sql','package.json','fixtures','public','policies','azure/storage.mjs','node_modules'],{maxBuffer:60000000,env:{...process.env,COPYFILE_DISABLE:'1'}});
  const hash=createHash('sha256').update(bundle).digest('hex');
  const token=az('account','get-access-token','--resource','https://storage.azure.com/','--query','accessToken');
  const upload=await fetch('https://'+cfg.storage+'.blob.core.windows.net/releases/'+hash+'.tgz',{method:'PUT',body:bundle,
    headers:{Authorization:'Bearer '+token,'x-ms-version':'2023-11-03','x-ms-date':new Date().toUTCString(),'x-ms-blob-type':'BlockBlob','If-None-Match':'*'}});
  if(!upload.ok && upload.status!==409 && upload.status!==412)throw Error('Upload '+upload.status);
  console.log('Uploaded private release',hash.slice(0,12),bundle.length);
  const vars={SHEA_RELEASE:hash,SHEA_OWNER:cfg.owner,SHEA_ORIGIN:cfg.url,SHEA_STORAGE:cfg.storage,AZURE_CLIENT_ID:cfg.mid,
    OFFICE_HOST:'0.0.0.0',OFFICE_PORT:'3100',OFFICE_AI_PROVIDER:'openai',OFFICE_AI_MODEL:local.OFFICE_AI_MODEL,
    OFFICE_HOSTED_AGENT_ID:local.OFFICE_HOSTED_AGENT_ID,OFFICE_POLICY_STORE_ID:policy.store,OFFICE_TRACING:'metadata'};
  const template={containers:[{name:'office',image:'docker.io/library/node:24-bookworm-slim',resources:{cpu:0.5,memory:'1Gi'},
    command:['node'],args:['--input-type=module','-e',readFileSync('azure/bootstrap.mjs','utf8')],
    env:[...Object.entries(vars).map(([name,value])=>({name,value})),{name:'OFFICE_AI_API_KEY',secretRef:'openai-api-key'}]}],
    scale:{minReplicas:0,maxReplicas:1,rules:[{name:'http',http:{metadata:{concurrentRequests:'10'}}}]}};
  if(action==='update'){
    await arm('','PATCH',{properties:{template}});
  } else {
    await arm('','PUT',{location:'eastus2',identity:{type:'UserAssigned',userAssignedIdentities:{[cfg.identity]:{}}},
      properties:{managedEnvironmentId:cfg.env,configuration:{activeRevisionsMode:'Single',
        ingress:{external:false,targetPort:3100,allowInsecure:false,transport:'auto'},
        secrets:['openai-api-key','entra-login'].map(name=>({name,identity:cfg.identity,keyVaultUrl:'https://'+cfg.kv+'.vault.azure.net/secrets/'+name}))},template}});
  }
  console.log('Deployment accepted');
} else throw Error('Use deploy, auth, status, open or update');
