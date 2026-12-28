Coloque aqui os modelos 3D (.glb) dos seus dois personagens jogáveis (cada um já com o kart):

  - pilot_1.glb   -> Slot 1 (Tigrão Turbo / Garra GT)
  - pilot_2.glb   -> Slot 2 (Luna Veloz / Cometa Paw)

Os arquivos são detectados automaticamente ao abrir o jogo!
Se algum arquivo ainda não existir, o jogo exibe o kart cartoon padrão automaticamente.

Convenção opcional de nomes dentro do .glb para animação automática:
  - Rodas dianteiras (esterçam + giram): Wheel_FL, Wheel_FR, Front_Left, Front_Right, Roda_Dianteira
  - Rodas traseiras (giram):             Wheel_RL, Wheel_RR, Rear_Left, Rear_Right, Roda_Traseira
  - Volante (gira nas curvas):           SteeringWheel, Steering, Volante
  - Cabeça do piloto (inclina na curva): Head, Cabeca, Driver_Head

Você também pode ajustar escala ou rotação inicial em src/game/characters.ts (modelScale / modelYawOffset).
