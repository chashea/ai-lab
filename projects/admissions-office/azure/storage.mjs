export {fixtures,revisionFile,recordHandler as azureHandler} from '../record-handler.mjs';

export function managedToken(env) {
  let current;
  return async ()=>{
    if (!current || current.expires_on*1000<Date.now()+120000) {
      const url=new URL(env.IDENTITY_ENDPOINT);
      url.search=new URLSearchParams({'api-version':'2019-08-01',resource:'https://storage.azure.com/',client_id:env.AZURE_CLIENT_ID});
      const response=await fetch(url,{headers:{'X-IDENTITY-HEADER':env.IDENTITY_HEADER},redirect:'error'});
      if (!response.ok) throw Error('Managed identity unavailable');
      current=await response.json();
    }
    return current.access_token;
  };
}

export {storage} from './rest.mjs';
