// Canonical Error Code Registry (PRD Section 10.2 & 16.1)

export const ErrorCode = {
  ERR_AUTH_INVALID_CREDENTIALS: 'ERR_AUTH_INVALID_CREDENTIALS',
  ERR_AUTH_RATE_LIMITED: 'ERR_AUTH_RATE_LIMITED',
  ERR_RATE_LIMITED: 'ERR_RATE_LIMITED',
  ERR_HOLD_LIMIT_EXCEEDED: 'ERR_HOLD_LIMIT_EXCEEDED',
  ERR_FORBIDDEN_ROLE: 'ERR_FORBIDDEN_ROLE',
  ERR_FORBIDDEN_TENANT: 'ERR_FORBIDDEN_TENANT',
  ERR_NOT_FOUND: 'ERR_NOT_FOUND',
  ERR_VALIDATION_FAILED: 'ERR_VALIDATION_FAILED',
  ERR_SLOT_UNAVAILABLE: 'ERR_SLOT_UNAVAILABLE',
  ERR_EXISTING_BOOKINGS: 'ERR_EXISTING_BOOKINGS',
  ERR_EXTENSION_CONFLICT: 'ERR_EXTENSION_CONFLICT',
  ERR_BOOKING_HOLD_EXPIRED: 'ERR_BOOKING_HOLD_EXPIRED',
  ERR_BOOKING_SLOT_TAKEN_REFUNDED: 'ERR_BOOKING_SLOT_TAKEN_REFUNDED',
  ERR_INVALID_STATE_TRANSITION: 'ERR_INVALID_STATE_TRANSITION',
  ERR_PASS_INVALID_SIGNATURE: 'ERR_PASS_INVALID_SIGNATURE',
  ERR_PASS_ALREADY_USED: 'ERR_PASS_ALREADY_USED',
  ERR_PASS_TOO_EARLY: 'ERR_PASS_TOO_EARLY',
  ERR_PASS_EXPIRED: 'ERR_PASS_EXPIRED',
  ERR_PASS_WRONG_SOCIETY: 'ERR_PASS_WRONG_SOCIETY',
  ERR_WEBHOOK_INVALID_SIGNATURE: 'ERR_WEBHOOK_INVALID_SIGNATURE',
  ERR_DUPLICATE_RESOURCE: 'ERR_DUPLICATE_RESOURCE',
}         ;

                                                                   

export const ERROR_HTTP_STATUS                            = {
  ERR_AUTH_INVALID_CREDENTIALS: 401,
  ERR_AUTH_RATE_LIMITED: 429,
  ERR_RATE_LIMITED: 429,
  ERR_HOLD_LIMIT_EXCEEDED: 429,
  ERR_FORBIDDEN_ROLE: 403,
  ERR_FORBIDDEN_TENANT: 403,
  ERR_NOT_FOUND: 404,
  ERR_VALIDATION_FAILED: 400,
  ERR_SLOT_UNAVAILABLE: 409,
  ERR_EXISTING_BOOKINGS: 409,
  ERR_EXTENSION_CONFLICT: 409,
  ERR_BOOKING_HOLD_EXPIRED: 410,
  ERR_BOOKING_SLOT_TAKEN_REFUNDED: 409,
  ERR_INVALID_STATE_TRANSITION: 409,
  ERR_PASS_INVALID_SIGNATURE: 400,
  ERR_PASS_ALREADY_USED: 409,
  ERR_PASS_TOO_EARLY: 422,
  ERR_PASS_EXPIRED: 410,
  ERR_PASS_WRONG_SOCIETY: 403,
  ERR_WEBHOOK_INVALID_SIGNATURE: 401,
  ERR_DUPLICATE_RESOURCE: 409,
};

export class DomainError extends Error {
                  code           ;
                  httpStatus        ;
                  details                          ;

  constructor(code           , message        , details                          ) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.httpStatus = ERROR_HTTP_STATUS[code] ?? 500;
    this.details = details;
  }
}

                                        
                
          
         
                       
                  
                            
                        
      
    
 

                                   
                 
          
                    
                    
                                      
    
         
                       
    
 
