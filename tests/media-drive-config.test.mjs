import test from 'node:test';
import assert from 'node:assert/strict';
import {driveConfig} from '../server/staff-config.js';
test('Drive picker exposes only a complete public OAuth configuration',()=>{
 const env={HOTEL_GOOGLE_DRIVE_CLIENT_ID:'123456789012-example.apps.googleusercontent.com',HOTEL_GOOGLE_PICKER_API_KEY:'AIza'+'x'.repeat(35),HOTEL_GOOGLE_CLOUD_PROJECT_NUMBER:'123456789012',GOOGLE_CLIENT_SECRET:'secret'};
 assert.deepEqual(driveConfig(env),{clientId:env.HOTEL_GOOGLE_DRIVE_CLIENT_ID,apiKey:env.HOTEL_GOOGLE_PICKER_API_KEY,appId:env.HOTEL_GOOGLE_CLOUD_PROJECT_NUMBER});
 for(const k of Object.keys(env).filter(k=>k.startsWith('HOTEL_')))assert.equal(driveConfig({...env,[k]:''}),null);
});
