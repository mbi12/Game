#include "LAGameMode.h"
#include "LAPlayerCharacter.h"

ALAGameMode::ALAGameMode()
{
    DefaultPawnClass = ALAPlayerCharacter::StaticClass();
}