"use strict";
// Retain only known machine-readable categories, never upstream messages or metadata.
const reasons=new Set(["API_KEY_INVALID","API_KEY_EXPIRED","API_KEY_SERVICE_BLOCKED","API_KEY_HTTP_REFERRER_BLOCKED","API_KEY_IP_ADDRESS_BLOCKED","API_KEY_ANDROID_APP_BLOCKED","API_KEY_IOS_APP_BLOCKED","SERVICE_DISABLED","BILLING_DISABLED","LOCATION_NOT_SUPPORTED","MODEL_NOT_FOUND","QUOTA_EXCEEDED","RATE_LIMIT_EXCEEDED","INVALID_ARGUMENT","FAILED_PRECONDITION","PERMISSION_DENIED","UNAUTHENTICATED","RESOURCE_EXHAUSTED","UNSUPPORTED_MIME_TYPE","INVALID_IMAGE","INVALID_AUDIO","INVALID_MODEL","INVALID_REQUEST"]);
function safeReason(value){return reasons.has(value)?value:null;}
function providerReason(error){
 const data=error?.response?.data?.error;
 if(!data||typeof data!=="object")return null;
 for(const item of Array.isArray(data.details)?data.details.slice(0,16):[]){
   const reason=safeReason(item?.reason);if(reason)return reason;
 }
 return safeReason(data.status);
}
module.exports={safeReason,providerReason};
