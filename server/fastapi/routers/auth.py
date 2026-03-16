from fastapi import APIRouter, Depends
from deps import verify_firebase_token
from models import HealthResponse, UserInfo

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
async def health_check():
    return HealthResponse(status="ok", service="fastapi", version="2.0.0")


@router.get("/api/me", response_model=UserInfo)
async def get_current_user(token: dict = Depends(verify_firebase_token)):
    sign_in_provider = token.get("firebase", {}).get("sign_in_provider")
    return UserInfo(
        uid=token.get("uid"),
        email=token.get("email"),
        name=token.get("name"),
        is_anonymous=sign_in_provider == "anonymous",
    )
