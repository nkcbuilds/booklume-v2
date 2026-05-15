from fastapi import APIRouter, Depends
from deps import verify_firebase_token, ensure_book_owner
from models import ImageAssetsResponse

router = APIRouter()


@router.get("/api/books/{book_id}/images", response_model=ImageAssetsResponse)
async def get_book_images(
    book_id: str,
    token: dict = Depends(verify_firebase_token),
):
    book_ref, _, _ = ensure_book_owner(book_id, token.get("uid"))
    assets = [
        doc.to_dict()
        for doc in book_ref.collection("image_assets").order_by("page_anchor").stream()
    ]
    return ImageAssetsResponse(book_id=book_id, assets=assets)
