import {handleHoldExpirationWorker} from '../server/hold-expiration-worker.js';
import staffConfig from '../server/staff-config.js';
import {handleStaffFolioPayment} from '../server/folio-payments.js';
import {handleStripeRoomRecovery} from '../server/stripe-room-recovery.js';
import {handleStaffInvite} from '../server/staff-invitations.js';
import {handleReceiptVerification,handleFoodOrderList} from '../server/receipt-verification.js';
import {handleAdminReconciliation,handlePaymentAudit,handlePaymentRefund} from '../server/staff-reconciliation.js';
import {handleNotificationWorker} from '../server/notification-outbox.js';
import {handlePropertyProvisioning} from '../server/property-provisioning.js';
export default async function handler(req,res){return req.query?.service==='property-provisioning'?handlePropertyProvisioning(req,res):req.query?.service==='stripe-room-recovery'?handleStripeRoomRecovery(req,res):req.query?.service==='folio-payment'?handleStaffFolioPayment(req,res):req.query?.service==='notification-worker'?handleNotificationWorker(req,res):req.query?.service==='hold-expiration-worker'?handleHoldExpirationWorker(req,res):req.query?.service==='staff-config'?staffConfig(req,res):req.query?.service==='staff-invite'?handleStaffInvite(req,res):req.query?.service==='food-orders'?handleFoodOrderList(req,res):req.query?.service==='receipt'?handleReceiptVerification(req,res):req.query?.service==='payment-audit'?handlePaymentAudit(req,res):req.query?.service==='payment-refund'?handlePaymentRefund(req,res):handleAdminReconciliation(req,res);}
