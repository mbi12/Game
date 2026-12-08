#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "LAPlayerCharacter.generated.h"

class USpringArmComponent;
class UCameraComponent;

UCLASS()
class LIFESTYLEAFRICAN_API ALAPlayerCharacter : public ACharacter
{
    GENERATED_BODY()

public:
    ALAPlayerCharacter();

protected:
    virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;

    void MoveForward(float Value);
    void MoveRight(float Value);
    void TurnCamera(float Value);
    void LookUpCamera(float Value);

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Camera")
    TObjectPtr<USpringArmComponent> CameraBoom;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Camera")
    TObjectPtr<UCameraComponent> FollowCamera;
};