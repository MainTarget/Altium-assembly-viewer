{***************************************************************************
  Assembly Viewer Exporter v9.10.3 no scheme for Altium Designer 25.x

  Geometry is intentionally inherited from the stable v9.7 parser:
    - board outline / coordinate normalization unchanged;
    - designator validation unchanged;
    - Bottom handling unchanged;
    - real footprint Overlay markers unchanged.

  v9.9 adds metadata only:
    - component.sourceUniqueId;
    - component.parameters object from IPCB_PrimitiveParameters;
    - pad.net;
    - pad.padType;
    - pad.layers[];
    - pad.drillShape.

  Run:
    1) Open *.PcbDoc and click inside PCB editor.
    2) File -> Run Script...
    3) Run ExportAssemblyJson_v9_10_3_no_scheme.
***************************************************************************}

Function HexDigit(N : Integer) : String;
Begin
    If N < 10 Then
        Result := IntToStr(N)
    Else
        Result := Copy('ABCDEF', N - 9, 1);
End;

Function Hex4(N : Integer) : String;
Begin
    Result := HexDigit((N Div 4096) Mod 16) +
              HexDigit((N Div 256) Mod 16) +
              HexDigit((N Div 16) Mod 16) +
              HexDigit(N Mod 16);
End;

Function JsonEscape(S : String) : String;
Var
    I  : Integer;
    C  : Integer;
    Ch : String;
Begin
    // JSON оставляем ASCII-only: все не-ASCII символы пишутся как \uXXXX.
    // Так не ломаются кОм/мкФ/±/%/русские буквы при SaveToFile из Altium Script.
    Result := '';
    For I := 1 To Length(S) Do
    Begin
        Ch := Copy(S, I, 1);
        C := Ord(Ch[1]);

        If C = 34 Then
            Result := Result + '\"'
        Else If C = 92 Then
            Result := Result + '\\'
        Else If C = 13 Then
            Result := Result + '\n'
        Else If C = 10 Then
            Result := Result + '\n'
        Else If C = 9 Then
            Result := Result + '\t'
        Else If (C < 32) Or (C > 126) Then
            Result := Result + '\u' + Hex4(C)
        Else
            Result := Result + Ch;
    End;
End;

Function CoordToMMStr(C : TCoord) : String;
Var
    V : Double;
Begin
    V := CoordToMMs(C);
    Result := StringReplace(FloatToStr(V), ',', '.', MkSet(rfReplaceAll));
End;

Function FloatToJsonStr(V : Double) : String;
Begin
    Result := StringReplace(FloatToStr(V), ',', '.', MkSet(rfReplaceAll));
End;

Function LayerToText(L : TLayer) : String;
Begin
    If L = eTopLayer Then
        Result := 'Top'
    Else If L = eBottomLayer Then
        Result := 'Bottom'
    Else
        Result := 'Other';
End;

Function GetBoardFileNameNoExt(Board : IPCB_Board) : String;
Var
    FN : String;
    P  : Integer;
Begin
    FN := Board.FileName;
    P := LastDelimiter('\/', FN);
    If P > 0 Then FN := Copy(FN, P + 1, Length(FN));
    P := LastDelimiter('.', FN);
    If P > 0 Then FN := Copy(FN, 1, P - 1);
    If FN = '' Then FN := 'assembly';
    Result := FN;
End;

Function PadXSizeMMStr(Pad : IPCB_Pad; CompLayer : TLayer) : String;
Begin
    If CompLayer = eBottomLayer Then
        Result := CoordToMMStr(Pad.BotXSize)
    Else
        Result := CoordToMMStr(Pad.TopXSize);
End;

Function PadYSizeMMStr(Pad : IPCB_Pad; CompLayer : TLayer) : String;
Begin
    If CompLayer = eBottomLayer Then
        Result := CoordToMMStr(Pad.BotYSize)
    Else
        Result := CoordToMMStr(Pad.TopYSize);
End;


Function PadShapeCodeStr(Pad : IPCB_Pad; CompLayer : TLayer) : String;
Begin
    // Экспортируем числовой код формы, чтобы не зависеть от названий enum в разных версиях AD.
    // Viewer дополнительно использует CRPercentage, поэтому даже без расшифровки enum форма будет близкой.
    If CompLayer = eBottomLayer Then
        Result := IntToStr(Pad.BotShape)
    Else
        Result := IntToStr(Pad.TopShape);
End;

Function PadShapeText(Pad : IPCB_Pad; CompLayer : TLayer) : String;
Var
    Code : Integer;
Begin
    If CompLayer = eBottomLayer Then
        Code := Pad.BotShape
    Else
        Code := Pad.TopShape;

    // В разных поколениях API имена enum могли отличаться, поэтому используем нейтральную строку.
    // Реальное скругление отдаётся отдельно через crPct.
    Result := 'altium-' + IntToStr(Code);
End;

Function PadCRPctStr(Pad : IPCB_Pad; CompLayer : TLayer) : String;
Var
    V : Integer;
Begin
    V := 0;
    Try
        If CompLayer = eBottomLayer Then
            V := Pad.CRPercentage[eBottomLayer]
        Else
            V := Pad.CRPercentage[eTopLayer];
    Except
        V := 0;
    End;
    Result := IntToStr(V);
End;

Function PadHoleSizeMMStr(Pad : IPCB_Pad) : String;
Begin
    Try
        Result := CoordToMMStr(Pad.HoleSize);
    Except
        Result := '0';
    End;
End;


Function PadShapeKindStr(Pad : IPCB_Pad; CompLayer : TLayer) : String;
Var
    W, H, HoleMM : Double;
    CR : Integer;
Begin
    W := 0;
    H := 0;
    HoleMM := 0;
    CR := 0;

    Try
        If CompLayer = eBottomLayer Then
        Begin
            W := CoordToMMs(Pad.BotXSize);
            H := CoordToMMs(Pad.BotYSize);
            CR := Pad.CRPercentage[eBottomLayer];
        End
        Else
        Begin
            W := CoordToMMs(Pad.TopXSize);
            H := CoordToMMs(Pad.TopYSize);
            CR := Pad.CRPercentage[eTopLayer];
        End;
    Except
        CR := 0;
    End;

    Try
        HoleMM := CoordToMMs(Pad.HoleSize);
    Except
        HoleMM := 0;
    End;

    // Универсальная нормализация для Viewer.
    // Даже если числовые enum форм отличаются между версиями AD,
    // Viewer получит человеко-понятный shapeKind.
    If HoleMM > 0.02 Then
    Begin
        If Abs(W - H) < 0.05 Then
            Result := 'circle'
        Else
            Result := 'oval';
        Exit;
    End;

    If CR >= 90 Then
    Begin
        If Abs(W - H) < 0.05 Then
            Result := 'circle'
        Else
            Result := 'oval';
        Exit;
    End;

    If CR > 0 Then
    Begin
        Result := 'roundedRect';
        Exit;
    End;

    Result := 'rect';
End;

Function LocalCoordX(PadX : TCoord; PadY : TCoord; CompX : TCoord; CompY : TCoord; RotDeg : Double) : String;
Var
    DX, DY, A, V : Double;
Begin
    DX := CoordToMMs(PadX - CompX);
    DY := CoordToMMs(PadY - CompY);
    A := -RotDeg * 3.14159265358979323846 / 180.0;
    V := DX * Cos(A) - DY * Sin(A);
    Result := FloatToJsonStr(V);
End;

Function LocalCoordY(PadX : TCoord; PadY : TCoord; CompX : TCoord; CompY : TCoord; RotDeg : Double) : String;
Var
    DX, DY, A, V : Double;
Begin
    DX := CoordToMMs(PadX - CompX);
    DY := CoordToMMs(PadY - CompY);
    A := -RotDeg * 3.14159265358979323846 / 180.0;
    V := DX * Sin(A) + DY * Cos(A);
    Result := FloatToJsonStr(V);
End;


Function GetComponentSourceUniqueId(Comp : IPCB_Component) : String;
Begin
    Result := '';
    Try
        Result := Trim(Comp.SourceUniqueId);
    Except
        Result := '';
    End;
End;

Procedure AddComponentParametersJson(Lines : TStringList; Comp : IPCB_Component);
Var
    ParamsIntf : IPCB_PrimitiveParameters;
    Param       : IPCB_Parameter;
    Items       : TStringList;
    I           : Integer;
    ParamName   : String;
    ParamValue  : String;
Begin
    Items := TStringList.Create;
    Try
        // Placed IPCB_Component exposes IPCB_PrimitiveParameters.
        // Metadata failure must never abort the geometry export.
        Try
            ParamsIntf := Comp;
            For I := 0 To ParamsIntf.Count() - 1 Do
            Begin
                Param := ParamsIntf.GetParameterByIndex(I);
                If Param <> Nil Then
                Begin
                    ParamName := Trim(Param.GetName());
                    If ParamName <> '' Then
                    Begin
                        ParamValue := Param.GetValue();
                        Items.Add('        "' + JsonEscape(ParamName) + '": "' +
                                  JsonEscape(ParamValue) + '"');
                    End;
                End;
            End;
        Except
        End;

        Lines.Add('      "parameters": {');
        For I := 0 To Items.Count - 1 Do
        Begin
            If I < Items.Count - 1 Then
                Lines.Add(Items[I] + ',')
            Else
                Lines.Add(Items[I]);
        End;
        Lines.Add('      }');
    Finally
        Items.Free;
    End;
End;

Function PadNetName(Pad : IPCB_Pad) : String;
Begin
    Result := '';
    Try
        If Pad.Net <> Nil Then
            Result := Pad.Net.Name;
    Except
        Result := '';
    End;
End;

Function PadTypeText(Pad : IPCB_Pad) : String;
Var
    HoleMM : Double;
Begin
    HoleMM := 0;
    Try
        HoleMM := CoordToMMs(Pad.HoleSize);
    Except
        HoleMM := 0;
    End;

    If (Pad.Layer = eMultiLayer) Or (HoleMM > 0.02) Then
        Result := 'th'
    Else
        Result := 'smd';
End;

Function PadLayersJson(Pad : IPCB_Pad) : String;
Begin
    If Pad.Layer = eTopLayer Then
        Result := '["Top"]'
    Else If Pad.Layer = eBottomLayer Then
        Result := '["Bottom"]'
    Else If Pad.Layer = eMultiLayer Then
        Result := '["Top", "Bottom"]'
    Else
        Result := '["Other"]';
End;

Function PadDrillShapeText(Pad : IPCB_Pad) : String;
Var
    HoleMM : Double;
Begin
    HoleMM := 0;
    Try
        HoleMM := CoordToMMs(Pad.HoleSize);
    Except
        HoleMM := 0;
    End;

    If HoleMM <= 0.02 Then
    Begin
        Result := 'none';
        Exit;
    End;

    Result := 'unknown';
    Try
        // TExtendedHoleType: eRoundHole, eSquareHole, eSlotHole.
        Case Pad.HoleType Of
            eRoundHole:  Result := 'round';
            eSquareHole: Result := 'square';
            eSlotHole:   Result := 'slot';
        End;
    Except
        Result := 'unknown';
    End;
End;


Procedure AddComponentPadsJson(Lines : TStringList; Comp : IPCB_Component);
Var
    PadIt    : IPCB_GroupIterator;
    Pad      : IPCB_Pad;
    FirstPad : Boolean;
    PRot     : Double;
Begin
    Lines.Add('      "pads": [');

    PadIt := Comp.GroupIterator_Create;
    PadIt.AddFilter_ObjectSet(MkSet(ePadObject));

    FirstPad := True;
    Pad := PadIt.FirstPCBObject;
    While Pad <> Nil Do
    Begin
        If Not FirstPad Then Lines.Add('        },');
        Lines.Add('        {');
        Lines.Add('          "x": ' + LocalCoordX(Pad.X, Pad.Y, Comp.X, Comp.Y, Comp.Rotation) + ',');
        Lines.Add('          "y": ' + LocalCoordY(Pad.X, Pad.Y, Comp.X, Comp.Y, Comp.Rotation) + ',');
        Lines.Add('          "w": ' + PadXSizeMMStr(Pad, Comp.Layer) + ',');
        Lines.Add('          "h": ' + PadYSizeMMStr(Pad, Comp.Layer) + ',');
        Lines.Add('          "shape": "' + PadShapeText(Pad, Comp.Layer) + '",');
        Lines.Add('          "shapeKind": "' + PadShapeKindStr(Pad, Comp.Layer) + '",');
        Lines.Add('          "shapeCode": ' + PadShapeCodeStr(Pad, Comp.Layer) + ',');
        Lines.Add('          "crPct": ' + PadCRPctStr(Pad, Comp.Layer) + ',');
        Lines.Add('          "hole": ' + PadHoleSizeMMStr(Pad) + ',');
        Lines.Add('          "pin": "' + JsonEscape(Pad.Name) + '",');

        // v9.9 semantic metadata. These fields do not affect rendering.
        Lines.Add('          "net": "' + JsonEscape(PadNetName(Pad)) + '",');
        Lines.Add('          "padType": "' + PadTypeText(Pad) + '",');
        Lines.Add('          "layers": ' + PadLayersJson(Pad) + ',');
        Lines.Add('          "drillShape": "' + PadDrillShapeText(Pad) + '",');

        PRot := Pad.Rotation - Comp.Rotation;
        Lines.Add('          "rotation": ' + FloatToJsonStr(PRot));
        FirstPad := False;
        Pad := PadIt.NextPCBObject;
    End;

    If Not FirstPad Then Lines.Add('        }');
    Comp.GroupIterator_Destroy(PadIt);

    Lines.Add('      ]');
End;


Function IsSameSideOverlay(ObjLayer : TLayer; CompLayer : TLayer) : Boolean;
Begin
    If CompLayer = eBottomLayer Then
        Result := (ObjLayer = eBottomOverlay)
    Else
        Result := (ObjLayer = eTopOverlay);
End;

Function IsComponentSilkLayer(ObjLayer : TLayer; CompLayer : TLayer) : Boolean;
Begin
    // Overlay must belong to the SAME side as the placed component.
    // Mechanical footprint graphics are still preserved because they are useful
    // for assembly/body outlines. Small marker circles are filtered separately
    // in AddComponentArcsSilkJson.
    If ObjLayer = eTopOverlay Then
        Result := (CompLayer <> eBottomLayer)
    Else If ObjLayer = eBottomOverlay Then
        Result := (CompLayer = eBottomLayer)
    Else
        Result := True;
End;

Procedure AddComponentTracksSilkJson(Lines : TStringList; Comp : IPCB_Component; Var FirstSilk : Boolean);
Var
    It : IPCB_GroupIterator;
    Tr : IPCB_Track;
Begin
    It := Comp.GroupIterator_Create;
    It.AddFilter_ObjectSet(MkSet(eTrackObject));
    Tr := It.FirstPCBObject;
    While Tr <> Nil Do
    Begin
        If IsComponentSilkLayer(Tr.Layer, Comp.Layer) Then
        Begin
            If Not FirstSilk Then Lines.Add('        },');
            Lines.Add('        {');
            Lines.Add('          "type": "line",');
            Lines.Add('          "layerCode": ' + IntToStr(Tr.Layer) + ',');
            Lines.Add('          "x1": ' + LocalCoordX(Tr.X1, Tr.Y1, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "y1": ' + LocalCoordY(Tr.X1, Tr.Y1, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "x2": ' + LocalCoordX(Tr.X2, Tr.Y2, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "y2": ' + LocalCoordY(Tr.X2, Tr.Y2, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "width": ' + CoordToMMStr(Tr.Width));
            FirstSilk := False;
        End;
        Tr := It.NextPCBObject;
    End;
    Comp.GroupIterator_Destroy(It);
End;

Procedure AddComponentArcsSilkJson(Lines : TStringList; Comp : IPCB_Component; Var FirstSilk : Boolean);
Var
    It             : IPCB_GroupIterator;
    Ar             : IPCB_Arc;
    IsFullCircle   : Boolean;
    IsSmallCircle  : Boolean;
    IsStrokeDot    : Boolean;
    IsMarker       : Boolean;
    RadiusMM       : Double;
    LineWidthMM    : Double;
    SweepDeg       : Double;
    ArcLengthMM    : Double;
    DotRadiusMM    : Double;
    ShouldExport   : Boolean;
Begin
    It := Comp.GroupIterator_Create;
    It.AddFilter_ObjectSet(MkSet(eArcObject));
    Ar := It.FirstPCBObject;

    While Ar <> Nil Do
    Begin
        SweepDeg := Abs(Ar.EndAngle - Ar.StartAngle);
        IsFullCircle := SweepDeg >= 359.9;
        RadiusMM := CoordToMMs(Ar.Radius);
        LineWidthMM := CoordToMMs(Ar.LineWidth);

        // Physical arc length in mm. Altium libraries sometimes create a visible
        // polarity/orientation dot as an almost zero-length Arc with a relatively
        // large LineWidth. With round line caps that primitive is visually a dot,
        // even though it is not a 0..360 circle.
        ArcLengthMM := RadiusMM * SweepDeg * 0.0174532925199433;

        IsSmallCircle := IsFullCircle And
                         (RadiusMM > 0.0) And
                         (RadiusMM <= 0.65);

        IsStrokeDot := (Not IsFullCircle) And
                       (LineWidthMM > 0.0) And
                       (ArcLengthMM <= LineWidthMM * 0.10);

        // Marker semantics are accepted only from the real Overlay on the same
        // component side. This keeps the v9.7 protection against Drill/Mechanical
        // service circles while recovering real Altium stroke-dots.
        IsMarker := (IsSmallCircle Or IsStrokeDot) And
                    IsSameSideOverlay(Ar.Layer, Comp.Layer);

        If IsSmallCircle Then
            ShouldExport := IsMarker
        Else
            ShouldExport := IsComponentSilkLayer(Ar.Layer, Comp.Layer);

        If ShouldExport Then
        Begin
            If Not FirstSilk Then Lines.Add('        },');
            Lines.Add('        {');
            Lines.Add('          "type": "arc",');
            Lines.Add('          "layerCode": ' + IntToStr(Ar.Layer) + ',');

            If IsMarker Then
                Lines.Add('          "markerRole": "orientationDot",');

            If IsStrokeDot And IsMarker Then
            Begin
                DotRadiusMM := LineWidthMM / 2.0;
                Lines.Add('          "markerRender": "strokeDot",');
                Lines.Add('          "dotRadius": ' + FloatToJsonStr(DotRadiusMM) + ',');
            End;

            Lines.Add('          "cx": ' + LocalCoordX(Ar.XCenter, Ar.YCenter, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "cy": ' + LocalCoordY(Ar.XCenter, Ar.YCenter, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "r": ' + CoordToMMStr(Ar.Radius) + ',');
            Lines.Add('          "a1": ' + FloatToJsonStr(Ar.StartAngle - Comp.Rotation) + ',');
            Lines.Add('          "a2": ' + FloatToJsonStr(Ar.EndAngle - Comp.Rotation) + ',');
            If IsFullCircle Then
                Lines.Add('          "fullCircle": true,')
            Else
                Lines.Add('          "fullCircle": false,');
            Lines.Add('          "width": ' + CoordToMMStr(Ar.LineWidth));
            FirstSilk := False;
        End;

        Ar := It.NextPCBObject;
    End;

    Comp.GroupIterator_Destroy(It);
End;



Procedure AddComponentRegionsSilkJson(Lines : TStringList; Comp : IPCB_Component; Var FirstSilk : Boolean);
Var
    It      : IPCB_GroupIterator;
    R       : IPCB_Region;
    C       : IPCB_Contour;
    I       : Integer;
    FirstPt : Boolean;
Begin
    // Regions are used in PCB footprints for solid polygonal graphics.
    // Export only Overlay regions here so copper/mask/paste regions cannot leak
    // into the assembly viewer.
    It := Comp.GroupIterator_Create;
    It.AddFilter_ObjectSet(MkSet(eRegionObject));
    R := It.FirstPCBObject;

    While R <> Nil Do
    Begin
        If IsSameSideOverlay(R.Layer, Comp.Layer) Then
        Begin
            Try
                C := R.MainContour;
                If (C <> Nil) And (C.Count >= 2) Then
                Begin
                    If Not FirstSilk Then Lines.Add('        },');
                    Lines.Add('        {');
                    Lines.Add('          "type": "region",');
                    Lines.Add('          "layerCode": ' + IntToStr(R.Layer) + ',');
                    Lines.Add('          "points": [');

                    FirstPt := True;
                    For I := 0 To C.Count - 1 Do
                    Begin
                        If Not FirstPt Then Lines.Add('            },');
                        Lines.Add('            {');
                        Lines.Add('              "x": ' + LocalCoordX(C.X[I], C.Y[I], Comp.X, Comp.Y, Comp.Rotation) + ',');
                        Lines.Add('              "y": ' + LocalCoordY(C.X[I], C.Y[I], Comp.X, Comp.Y, Comp.Rotation));
                        FirstPt := False;
                    End;

                    If Not FirstPt Then Lines.Add('            }');
                    Lines.Add('          ]');
                    FirstSilk := False;
                End;
            Except
                // Some old/converted primitives may not expose MainContour
                // through scripting. Skip only that primitive rather than fail export.
            End;
        End;

        R := It.NextPCBObject;
    End;

    Comp.GroupIterator_Destroy(It);
End;


Procedure AddComponentFillsSilkJson(Lines : TStringList; Comp : IPCB_Component; Var FirstSilk : Boolean);
Var
    It : IPCB_GroupIterator;
    F  : IPCB_Fill;
    CX, CY : TCoord;
Begin
    // Export only real Overlay fills. Do not use IsComponentSilkLayer(True) here,
    // otherwise copper/mask/paste fills inside a footprint could leak into the Viewer.
    It := Comp.GroupIterator_Create;
    It.AddFilter_ObjectSet(MkSet(eFillObject));
    F := It.FirstPCBObject;
    While F <> Nil Do
    Begin
        If IsSameSideOverlay(F.Layer, Comp.Layer) Then
        Begin
            CX := (F.X1Location + F.X2Location) Div 2;
            CY := (F.Y1Location + F.Y2Location) Div 2;

            If Not FirstSilk Then Lines.Add('        },');
            Lines.Add('        {');
            Lines.Add('          "type": "fill",');
            Lines.Add('          "layerCode": ' + IntToStr(F.Layer) + ',');
            Lines.Add('          "cx": ' + LocalCoordX(CX, CY, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "cy": ' + LocalCoordY(CX, CY, Comp.X, Comp.Y, Comp.Rotation) + ',');
            Lines.Add('          "w": ' + CoordToMMStr(Abs(F.X2Location - F.X1Location)) + ',');
            Lines.Add('          "h": ' + CoordToMMStr(Abs(F.Y2Location - F.Y1Location)) + ',');
            Lines.Add('          "rotation": ' + FloatToJsonStr(F.Rotation - Comp.Rotation));
            FirstSilk := False;
        End;
        F := It.NextPCBObject;
    End;
    Comp.GroupIterator_Destroy(It);
End;

Function GetComponentRef(Comp : IPCB_Component) : String;
Var
    S : String;
Begin
    S := '';

    // Preferred source: the designator of the corresponding schematic component.
    // This avoids using a visible Name text that may contain a pin/net label
    // in some PCB components/footprints.
    Try
        S := Trim(Comp.SourceDesignator);
    Except
        S := '';
    End;

    // Backward-compatible fallback for PCB-only components or old projects
    // where SourceDesignator is not populated.
    If S = '' Then
    Begin
        Try
            If Comp.Name <> Nil Then
                S := Trim(Comp.Name.Text);
        Except
            S := '';
        End;
    End;

    Result := S;
End;

Function IsStrictDesignator(S : String) : Boolean;
Var
    I        : Integer;
    HasDigit : Boolean;
    SeenDigit: Boolean;
    C        : Char;
Begin
    Result := False;
    S := Trim(S);
    If (S = '') Or (Length(S) > 24) Then Exit;

    // PCB designator: letters first, digits last (R1, DD12, VT3, X1...).
    // This deliberately rejects pin labels such as 5V, 3V3 and GND.
    HasDigit := False;
    SeenDigit := False;
    For I := 1 To Length(S) Do
    Begin
        C := S[I];
        If (C >= '0') And (C <= '9') Then
        Begin
            HasDigit := True;
            SeenDigit := True;
        End
        Else If ((C >= 'A') And (C <= 'Z')) Or ((C >= 'a') And (C <= 'z')) Or (C = '_') Then
        Begin
            If SeenDigit Then Exit;
        End
        Else
            Exit;
    End;

    If Not HasDigit Then Exit;
    If (S[1] >= '0') And (S[1] <= '9') Then Exit;
    Result := True;
End;

Procedure AddComponentTextsSilkJson(Lines : TStringList; Comp : IPCB_Component; Var FirstSilk : Boolean);
Begin
    // Component designator is exported separately in absolute board coordinates.
    // Keeping it inside local footprint silk would mirror the glyphs on Bottom
    // and would make its position depend on the component transform.
End;

Procedure AddComponentDesignatorJson(Lines : TStringList; Comp : IPCB_Component);
Var
    T       : IPCB_Text;
    Txt     : String;
    IsShown : Boolean;
Begin
    T := Comp.Name;

    Lines.Add('      "designator": {');
    If T = Nil Then
    Begin
        Lines.Add('        "visible": false,');
        Lines.Add('        "text": ""');
        Lines.Add('      }');
        Exit;
    End;

    // IMPORTANT:
    // components[].ref is the canonical BOM/reference value and may legitimately
    // come from SourceDesignator. The text DRAWN on the PCB must come from the
    // actual Component Name text object, because that is what Altium shows on
    // Overlay and where its real X/Y/rotation live.
    Txt := Trim(T.Text);

    IsShown := True;
    Try
        IsShown := Not T.IsHidden;
    Except
        IsShown := True;
    End;

    If Not IsSameSideOverlay(T.Layer, Comp.Layer) Then
        IsShown := False;

    // Restore the semantic validation that existed in the stable v9.0 exporter.
    // This rejects pin/net labels and pure pin numbers (7, 11, 5V, GND, 3V3...)
    // as DRAWN component designators, without hard-coding any particular value.
    If Not IsStrictDesignator(Txt) Then
        IsShown := False;

    If IsShown Then
        Lines.Add('        "visible": true,')
    Else
        Lines.Add('        "visible": false,');
    Lines.Add('        "text": "' + JsonEscape(Txt) + '",');
    Lines.Add('        "x": ' + CoordToMMStr(T.XLocation) + ',');
    Lines.Add('        "y": ' + CoordToMMStr(T.YLocation) + ',');
    Lines.Add('        "rotation": ' + FloatToJsonStr(T.Rotation) + ',');
    Lines.Add('        "size": ' + CoordToMMStr(T.Size) + ',');
    Lines.Add('        "strokeWidth": ' + CoordToMMStr(T.Width) + ',');
    If T.MirrorFlag Then
        Lines.Add('        "mirrored": true')
    Else
        Lines.Add('        "mirrored": false');
    Lines.Add('      }');
End;

Procedure AddComponentSilkJson(Lines : TStringList; Comp : IPCB_Component);
Var
    FirstSilk : Boolean;
Begin
    Lines.Add('      "silk": [');
    FirstSilk := True;
    AddComponentTracksSilkJson(Lines, Comp, FirstSilk);
    AddComponentArcsSilkJson(Lines, Comp, FirstSilk);
    AddComponentFillsSilkJson(Lines, Comp, FirstSilk);
    AddComponentRegionsSilkJson(Lines, Comp, FirstSilk);
    AddComponentTextsSilkJson(Lines, Comp, FirstSilk);
    If Not FirstSilk Then Lines.Add('        }');
    Lines.Add('      ]');
End;


Procedure AddOutlinePointJson(Lines : TStringList; X, Y : Double; Var FirstPoint : Boolean);
Begin
    If Not FirstPoint Then Lines.Add('      },');
    Lines.Add('      {');
    Lines.Add('        "x": ' + FloatToJsonStr(X) + ',');
    Lines.Add('        "y": ' + FloatToJsonStr(Y));
    FirstPoint := False;
End;

Function DistanceSq(X1, Y1, X2, Y2 : Double) : Double;
Begin
    Result := (X1-X2)*(X1-X2) + (Y1-Y2)*(Y1-Y2);
End;

Procedure AddBoardJson(Lines : TStringList; Board : IPCB_Board);
Var
    BR         : TCoordRect;
    I, J, K    : Integer;
    Steps      : Integer;
    FirstPoint : Boolean;
    Seg        : TPolySegment;
    NextSeg    : TPolySegment;
    SX, SY     : Double;
    EX, EY     : Double;
    CX, CY, R  : Double;
    A1, A2     : Double;
    SA, EA     : Double;
    Delta      : Double;
    P1X, P1Y   : Double;
    P2X, P2Y   : Double;
    D1, D2     : Double;
    A          : Double;
Begin
    Board.BoardOutline.Invalidate;
    Board.BoardOutline.Rebuild;
    Board.BoardOutline.Validate;
    BR := Board.BoardOutline.BoundingRectangle;

    Lines.Add('  "board": {');
    Lines.Add('    "x": ' + CoordToMMStr(BR.Left) + ',');
    Lines.Add('    "y": ' + CoordToMMStr(BR.Bottom) + ',');
    Lines.Add('    "width": ' + CoordToMMStr(BR.Right - BR.Left) + ',');
    Lines.Add('    "height": ' + CoordToMMStr(BR.Top - BR.Bottom) + ',');
    Lines.Add('    "outline": [');

    // Convert BoardOutline arcs to a dense ordered polyline. This avoids SVG
    // sweep-direction ambiguity on concave notches and rounded corners.
    FirstPoint := True;
    For I := 0 To Board.BoardOutline.PointCount - 1 Do
    Begin
        J := I + 1;
        If J >= Board.BoardOutline.PointCount Then J := 0;
        Seg := Board.BoardOutline.Segments[I];
        NextSeg := Board.BoardOutline.Segments[J];

        SX := CoordToMMs(Seg.vx);
        SY := CoordToMMs(Seg.vy);
        EX := CoordToMMs(NextSeg.vx);
        EY := CoordToMMs(NextSeg.vy);

        If FirstPoint Then AddOutlinePointJson(Lines, SX, SY, FirstPoint);

        If Seg.Kind = ePolySegmentLine Then
            AddOutlinePointJson(Lines, EX, EY, FirstPoint)
        Else
        Begin
            CX := CoordToMMs(Seg.cx);
            CY := CoordToMMs(Seg.cy);
            R  := CoordToMMs(Seg.Radius);
            A1 := Seg.Angle1;
            A2 := Seg.Angle2;

            P1X := CX + R * Cos(A1 * 3.14159265358979323846 / 180.0);
            P1Y := CY + R * Sin(A1 * 3.14159265358979323846 / 180.0);
            P2X := CX + R * Cos(A2 * 3.14159265358979323846 / 180.0);
            P2Y := CY + R * Sin(A2 * 3.14159265358979323846 / 180.0);
            D1 := DistanceSq(SX, SY, P1X, P1Y);
            D2 := DistanceSq(SX, SY, P2X, P2Y);
            If D1 <= D2 Then
            Begin
                SA := A1;
                EA := A2;
            End
            Else
            Begin
                SA := A2;
                EA := A1;
            End;

            Delta := EA - SA;
            While Delta > 180.0 Do Delta := Delta - 360.0;
            While Delta <= -180.0 Do Delta := Delta + 360.0;
            Steps := Trunc(Abs(Delta) / 3.0) + 1;
            If Steps < 2 Then Steps := 2;

            For K := 1 To Steps Do
            Begin
                A := SA + Delta * K / Steps;
                If K = Steps Then
                    AddOutlinePointJson(Lines, EX, EY, FirstPoint)
                Else
                    AddOutlinePointJson(Lines,
                        CX + R * Cos(A * 3.14159265358979323846 / 180.0),
                        CY + R * Sin(A * 3.14159265358979323846 / 180.0),
                        FirstPoint);
            End;
        End;
    End;

    If Not FirstPoint Then Lines.Add('      }');
    Lines.Add('    ]');
    Lines.Add('  },');
End;


Procedure AddOverlayTrackItemJson(Lines : TStringList; Tr : IPCB_Track; Var FirstItem : Boolean);
Begin
    If Not FirstItem Then Lines.Add('        },');
    Lines.Add('        {');
    Lines.Add('          "type": "line",');
    Lines.Add('          "x1": ' + CoordToMMStr(Tr.X1) + ',');
    Lines.Add('          "y1": ' + CoordToMMStr(Tr.Y1) + ',');
    Lines.Add('          "x2": ' + CoordToMMStr(Tr.X2) + ',');
    Lines.Add('          "y2": ' + CoordToMMStr(Tr.Y2) + ',');
    Lines.Add('          "width": ' + CoordToMMStr(Tr.Width));
    FirstItem := False;
End;

Procedure AddOverlayArcItemJson(Lines : TStringList; Ar : IPCB_Arc; Var FirstItem : Boolean);
Begin
    If Not FirstItem Then Lines.Add('        },');
    Lines.Add('        {');
    Lines.Add('          "type": "arc",');
    Lines.Add('          "cx": ' + CoordToMMStr(Ar.XCenter) + ',');
    Lines.Add('          "cy": ' + CoordToMMStr(Ar.YCenter) + ',');
    Lines.Add('          "r": ' + CoordToMMStr(Ar.Radius) + ',');
    Lines.Add('          "a1": ' + FloatToJsonStr(Ar.StartAngle) + ',');
    Lines.Add('          "a2": ' + FloatToJsonStr(Ar.EndAngle) + ',');
    Lines.Add('          "width": ' + CoordToMMStr(Ar.LineWidth));
    FirstItem := False;
End;


Procedure AddOverlayFillItemJson(Lines : TStringList; F : IPCB_Fill; Var FirstItem : Boolean);
Begin
    // AD25: skip fill primitives in this hotfix; X1/Y1 are not available on IPCB_Fill.
End;

Procedure AddOverlayTextItemJson(Lines : TStringList; T : IPCB_Text; Var FirstItem : Boolean);
Begin
    // Full overlay debug mode is graphics-only. Text is intentionally skipped.
End;

Procedure AddOverlayLayerJson(Lines : TStringList; Board : IPCB_Board; TargetLayer : TLayer; LayerName : String);
Var
    TrackIt   : IPCB_BoardIterator;
    ArcIt     : IPCB_BoardIterator;
    FillIt    : IPCB_BoardIterator;
    Tr        : IPCB_Track;
    Ar        : IPCB_Arc;
    F         : IPCB_Fill;
    FirstItem : Boolean;
Begin
    Lines.Add('    "' + LayerName + '": [');
    FirstItem := True;

    TrackIt := Board.BoardIterator_Create;
    TrackIt.AddFilter_ObjectSet(MkSet(eTrackObject));
    TrackIt.AddFilter_LayerSet(AllLayers);
    TrackIt.AddFilter_Method(eProcessAll);

    Tr := TrackIt.FirstPCBObject;
    While Tr <> Nil Do
    Begin
        If Tr.Layer = TargetLayer Then
            AddOverlayTrackItemJson(Lines, Tr, FirstItem);
        Tr := TrackIt.NextPCBObject;
    End;
    Board.BoardIterator_Destroy(TrackIt);

    ArcIt := Board.BoardIterator_Create;
    ArcIt.AddFilter_ObjectSet(MkSet(eArcObject));
    ArcIt.AddFilter_LayerSet(AllLayers);
    ArcIt.AddFilter_Method(eProcessAll);

    Ar := ArcIt.FirstPCBObject;
    While Ar <> Nil Do
    Begin
        If Ar.Layer = TargetLayer Then
            AddOverlayArcItemJson(Lines, Ar, FirstItem);
        Ar := ArcIt.NextPCBObject;
    End;
    Board.BoardIterator_Destroy(ArcIt);

    // Fill export disabled in v8.7.1 hotfix.

    // Text skipped intentionally in full overlay debug mode.

    If Not FirstItem Then Lines.Add('        }');
    Lines.Add('    ]');
End;

Procedure AddOverlaysJson(Lines : TStringList; Board : IPCB_Board);
Begin
    Lines.Add('  "overlays": {');
    AddOverlayLayerJson(Lines, Board, eTopOverlay, 'top');
    Lines.Add('    ,');
    AddOverlayLayerJson(Lines, Board, eBottomOverlay, 'bottom');
    Lines.Add('  },');
End;

Procedure ExportAssemblyJson_v9_10_3_no_scheme;
Var
    Board       : IPCB_Board;
    Iterator    : IPCB_BoardIterator;
    Comp        : IPCB_Component;
    Lines       : TStringList;
    OutFile     : String;
    First       : Boolean;
    ProjectName : String;
Begin
    Board := PCBServer.GetCurrentPCBBoard;

    If Board = Nil Then
    Begin
        ShowMessage('Open a PCB document first. Click inside PCB editor, then run script again.');
        Exit;
    End;

    ProjectName := GetBoardFileNameNoExt(Board);
    OutFile := ExtractFilePath(Board.FileName) + ProjectName + '.assembly.json';

    Lines := TStringList.Create;
    Try
        Lines.Add('{');
        Lines.Add('  "schema": "assembly-viewer-v9.10.3-no-scheme",');
        Lines.Add('  "project": "' + JsonEscape(ProjectName) + '",');
        Lines.Add('  "source": "Altium Designer",');
        Lines.Add('  "boardFile": "' + JsonEscape(Board.FileName) + '",');
        Lines.Add('  "generatedAt": "' + FormatDateTime('yyyy-mm-dd hh:nn:ss', Now) + '",');
        AddBoardJson(Lines, Board);
        AddOverlaysJson(Lines, Board);
        Lines.Add('  "components": [');

        Iterator := Board.BoardIterator_Create;
        Iterator.AddFilter_ObjectSet(MkSet(eComponentObject));
        Iterator.AddFilter_LayerSet(AllLayers);
        Iterator.AddFilter_Method(eProcessAll);

        First := True;
        Comp := Iterator.FirstPCBObject;
        While Comp <> Nil Do
        Begin
            If Not First Then Lines.Add('    },');
            Lines.Add('    {');
            Lines.Add('      "ref": "' + JsonEscape(GetComponentRef(Comp)) + '",');
            Lines.Add('      "sourceUniqueId": "' + JsonEscape(GetComponentSourceUniqueId(Comp)) + '",');
            Lines.Add('      "comment": "' + JsonEscape(Comp.Comment.Text) + '",');
            Lines.Add('      "footprint": "' + JsonEscape(Comp.Pattern) + '",');
            Lines.Add('      "layer": "' + LayerToText(Comp.Layer) + '",');
            Lines.Add('      "x": ' + CoordToMMStr(Comp.X) + ',');
            Lines.Add('      "y": ' + CoordToMMStr(Comp.Y) + ',');
            Lines.Add('      "rotation": ' + FloatToJsonStr(Comp.Rotation) + ',');
            AddComponentParametersJson(Lines, Comp);
            Lines.Add(',');
            AddComponentDesignatorJson(Lines, Comp);
            Lines.Add(',');
            AddComponentPadsJson(Lines, Comp);
            Lines.Add(',');
            AddComponentSilkJson(Lines, Comp);

            First := False;
            Comp := Iterator.NextPCBObject;
        End;

        If Not First Then Lines.Add('    }');

        Board.BoardIterator_Destroy(Iterator);

        Lines.Add('  ]');
        Lines.Add('}');

        Lines.SaveToFile(OutFile);
        ShowMessage('Assembly JSON v9.10.3 no scheme exported:' + #13#10 + OutFile);
    Finally
        Lines.Free;
    End;
End;
