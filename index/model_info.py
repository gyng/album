"""Read the indexer's embedding configuration without loading inference libraries."""

import json

from media_embedding import MODEL_ID, MODEL_REVISION


def embedding_model_info():
    return {
        "embeddingModelIds": [MODEL_ID],
        "embeddingModelId": MODEL_ID,
        "embeddingModelRevisions": {MODEL_ID: MODEL_REVISION},
    }


if __name__ == "__main__":
    print(json.dumps(embedding_model_info()))
