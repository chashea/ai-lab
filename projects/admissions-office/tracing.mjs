import {MultiTracingProcessor, OpenAITracingExporter, Span, Trace} from '@openai/agents';

const roles=new Set([
  'Transcript reader','Extracurricular record checker','Student essay reader',
  'Teacher reference reader','Fictional course rigor reviewer',
  'Fictional course and activity reviewer','Fictional admissions policy reviewer',
  'Admissions correspondence','Decision correspondence',
]);

// Keep the SDK's automatic response spans and exception objects out of the export.
export function privateTracing(key,waitUntil=()=>{}) {
  const isolated=new MultiTracingProcessor();
  const exporter=new OpenAITracingExporter({apiKey:key,maxRetries:2});
  return async function traceRun(role,execute) {
    const trace=new Trace({name:'Shea admissions'},isolated);
    const span=new Span({traceId:trace.traceId,data:{
      type:'agent',name:roles.has(role) ? role : 'Admissions agent',
    }},isolated);
    await trace.start();
    span.start();
    try {
      return await execute();
    } catch (error) {
      span.setError({message:'Agent run failed',data:{}});
      throw error;
    } finally {
      span.end();
      await trace.end();
      // Export only the two isolated objects. A telemetry outage must not block reviews.
      waitUntil(exporter.export([trace,span],AbortSignal.timeout(8000))
        .catch(()=>console.warn('Admissions trace export unavailable.')));
    }
  };
}
